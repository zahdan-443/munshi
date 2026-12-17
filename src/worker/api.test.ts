import { beforeAll, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Env } from './env';
import worker from './index';
import { executeTool, TOOL_DECLARATIONS } from './ai/tools';
import { runScheduledBriefing } from './routes/api';

const PASSCODE = 'test-passcode-1234567890';
const SECRET = 'test-session-secret-1234567890abcdef';

class SqliteStatement {
  constructor(
    private readonly db: {
      prepare: (sql: string) => {
        get: (...args: unknown[]) => Record<string, unknown> | undefined;
        all: (...args: unknown[]) => Record<string, unknown>[];
        run: (...args: unknown[]) => { changes: number; lastInsertRowid: number };
      };
    },
    private readonly sql: string,
    private readonly args: unknown[] = [],
  ) {}

  bind(...args: unknown[]) {
    return new SqliteStatement(this.db, this.sql, args);
  }

  async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.args);
    if (!row) return null;
    if (col) return (row[col] ?? null) as T;
    return row as T;
  }

  async all<T = Record<string, unknown>>() {
    const results = this.db.prepare(this.sql).all(...this.args) as T[];
    return { results, success: true, meta: { changes: 0, duration: 0, last_row_id: 0, served_by: 'test' } };
  }

  async run() {
    const result = this.db.prepare(this.sql).run(...this.args);
    return {
      results: [],
      success: true,
      meta: { changes: result.changes, duration: 0, last_row_id: result.lastInsertRowid, served_by: 'test' },
    };
  }
}

class SqliteD1 {
  private readonly db: {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      get: (...args: unknown[]) => Record<string, unknown> | undefined;
      all: (...args: unknown[]) => Record<string, unknown>[];
      run: (...args: unknown[]) => { changes: number; lastInsertRowid: number };
    };
  };

  constructor() {
    this.db = new DatabaseSync(':memory:') as unknown as SqliteD1['db'];
  }

  prepare(sql: string) {
    return new SqliteStatement(this.db, sql);
  }

  async exec(sql: string) {
    this.db.exec(sql);
    return { count: 0, duration: 0 };
  }
}

function loadDefaultSchema(db: SqliteD1): void {
  for (const file of ['migrations/0001_initial.sql', 'scripts/seed.sql']) {
    const sql = readFileSync(join(process.cwd(), file), 'utf8');
    // Execute statement by statement so comments and PRAGMA lines behave.
    db.exec(sql);
  }
}

const env = {} as Env;
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext;
let sessionCookie = '';

async function call(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string; ip?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.cookie) headers.cookie = options.cookie;
  headers['CF-Connecting-IP'] = options.ip ?? '10.0.0.1';
  const request = new Request(`https://munshi.test${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return worker.fetch(request, env, ctx);
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

beforeAll(async () => {
  const db = new SqliteD1();
  loadDefaultSchema(db);
  Object.assign(env, {
    DB: db as unknown as D1Database,
    ASSETS: { fetch: async () => new Response('asset') } as unknown as Fetcher,
    APP_NAME: 'Munshi',
    MUNSHI_PASSCODE: PASSCODE,
    SESSION_SECRET: SECRET,
    DEV_FAKE_AI: 'true',
    GEMINI_API_KEY: '',
  });

  const login = await call('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE } });
  expect(login.status).toBe(200);
  const setCookie = login.headers.get('set-cookie') ?? '';
  sessionCookie = setCookie.split(';')[0];
  expect(sessionCookie).toContain('munshi_session=');
});

describe('health and auth', () => {
  it('serves health publicly with security headers', async () => {
    const response = await call('/api/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
    const data = await json<{ ok: boolean; app: string }>(response);
    expect(data.ok).toBe(true);
    expect(data.app).toBe('Munshi');
  });

  it('protects API routes without a session', async () => {
    const response = await call('/api/bootstrap');
    expect(response.status).toBe(401);
    const response2 = await call('/api/tasks', { method: 'POST', body: { title: 'x' } });
    expect(response2.status).toBe(401);
  });

  it('rejects a wrong passcode and accepts the owner passcode', async () => {
    const bad = await call('/api/auth/login', {
      method: 'POST',
      body: { passcode: 'wrong' },
      ip: '10.9.9.9',
    });
    expect(bad.status).toBe(401);
    expect((await json<{ error: string }>(bad)).error).toBe('invalid_passcode');

    const session = await call('/api/auth/session', { cookie: sessionCookie });
    const data = await json<{ authenticated: boolean; configured: boolean }>(session);
    expect(data.authenticated).toBe(true);
    expect(data.configured).toBe(true);
  });

  it('throttles repeated wrong passcodes per IP', async () => {
    const ip = '10.8.8.8';
    for (let i = 0; i < 8; i += 1) {
      const res = await call('/api/auth/login', { method: 'POST', body: { passcode: 'nope' }, ip });
      expect(res.status).toBe(401);
    }
    const locked = await call('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE }, ip });
    expect(locked.status).toBe(429);
    expect((await json<{ error: string }>(locked)).error).toBe('too_many_attempts');
  });

  it('bootstraps with seeded business knowledge', async () => {
    const response = await call('/api/bootstrap', { cookie: sessionCookie });
    expect(response.status).toBe(200);
    const data = await json<{
      authenticated: boolean;
      aiConfigured: boolean;
      counts: { knowledge: number };
      chats: unknown[];
    }>(response);
    expect(data.authenticated).toBe(true);
    expect(data.aiConfigured).toBe(true);
    expect(data.counts.knowledge).toBeGreaterThanOrEqual(7);
    expect(Array.isArray(data.chats)).toBe(true);
  });
});

describe('knowledge', () => {
  it('finds fleet knowledge and never stores rates in the seed', async () => {
    const response = await call('/api/knowledge?q=mazda%20fabric', { cookie: sessionCookie });
    expect(response.status).toBe(200);
    const data = await json<{ knowledge: Array<{ id: string; title: string; content: string }> }>(response);
    expect(data.knowledge.length).toBeGreaterThan(0);
    expect(data.knowledge.some((entry) => entry.title === 'Truck fleet')).toBe(true);

    const all = await json<{ knowledge: Array<{ title: string; content: string }> }>(
      await call('/api/knowledge', { cookie: sessionCookie }),
    );
    const rateRule = all.knowledge.find((entry) => entry.title.startsWith('Rate policy'));
    expect(rateRule?.content).toContain('never set');
    expect(rateRule?.content).not.toMatch(/\bRs\.?\s*\d/);
  });

  it('creates and deletes knowledge entries', async () => {
    const created = await call('/api/knowledge', {
      method: 'POST',
      cookie: sessionCookie,
      body: { title: 'Test route note', content: 'Samundri to Sahiwal trips are confirmed by the owner.', tags: 'routes' },
    });
    expect(created.status).toBe(201);
    const { knowledge } = await json<{ knowledge: { id: string } }>(created);
    const deleted = await call(`/api/knowledge/${knowledge.id}`, { method: 'DELETE', cookie: sessionCookie });
    expect(deleted.status).toBe(200);
  });
});

describe('chat', () => {
  it('runs a chat turn and saves messages (local preview mode)', async () => {
    const response = await call('/api/chat', {
      method: 'POST',
      cookie: sessionCookie,
      body: { message: 'Assalam-o-Alaikum Munshi', language: 'roman' },
    });
    expect(response.status).toBe(200);
    const data = await json<{ chatId: string; reply: string; toolCalls: string[] }>(response);
    expect(data.chatId).toBeTruthy();
    expect(data.reply).toContain('local preview mode');
    expect(data.toolCalls).toEqual([]);

    const chat = await json<{ chat: { id: string }; messages: Array<{ role: string; content: string }> }>(
      await call(`/api/chats/${data.chatId}`, { cookie: sessionCookie }),
    );
    expect(chat.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(chat.messages[1].content).toContain('local preview mode');

    const list = await json<{ chats: Array<{ id: string; lastMessage?: string }> }>(
      await call('/api/chats', { cookie: sessionCookie }),
    );
    expect(list.chats.some((item) => item.id === data.chatId)).toBe(true);

    const removed = await call(`/api/chats/${data.chatId}`, { method: 'DELETE', cookie: sessionCookie });
    expect(removed.status).toBe(200);
  });

  it('validates the message', async () => {
    const response = await call('/api/chat', { method: 'POST', cookie: sessionCookie, body: { message: '   ' } });
    expect(response.status).toBe(400);
  });
});

describe('desk records', () => {
  it('creates, updates and lists tasks', async () => {
    const created = await call('/api/tasks', {
      method: 'POST',
      cookie: sessionCookie,
      body: { title: 'Call Lahore customer', priority: 'high', category: 'work', dueAt: Date.now() + 86400000 },
    });
    expect(created.status).toBe(201);
    const { task } = await json<{ task: { id: string; status: string; title: string } }>(created);
    expect(task.status).toBe('open');

    const updated = await call(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      cookie: sessionCookie,
      body: { status: 'done' },
    });
    const updatedData = await json<{ task: { status: string } }>(updated);
    expect(updatedData.task.status).toBe('done');

    const list = await json<{ tasks: Array<{ id: string }> }>(await call('/api/tasks', { cookie: sessionCookie }));
    expect(list.tasks.some((item) => item.id === task.id)).toBe(true);
  });

  it('creates, updates and lists leads without any rate field', async () => {
    const created = await call('/api/leads', {
      method: 'POST',
      cookie: sessionCookie,
      body: {
        name: 'Ahmed Traders',
        phone: '03001234567',
        origin: 'Faisalabad',
        destination: 'Karachi',
        goods: 'Textile',
        tonnage: '8',
        status: 'new',
        rate: 999999,
      },
    });
    expect(created.status).toBe(201);
    const { lead } = await json<{ lead: Record<string, unknown> & { id: string } }>(created);
    expect(lead.id).toBeTruthy();
    expect(lead.status).toBe('new');
    expect(JSON.stringify(lead)).not.toContain('999999');
    expect('rate' in lead).toBe(false);

    const updated = await json<{ lead: { status: string } }>(
      await call(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        cookie: sessionCookie,
        body: { status: 'quoted' },
      }),
    );
    expect(updated.lead.status).toBe('quoted');

    const list = await json<{ leads: Array<{ id: string }> }>(await call('/api/leads', { cookie: sessionCookie }));
    expect(list.leads.some((item) => item.id === lead.id)).toBe(true);
  });

  it('creates and deletes notes', async () => {
    const created = await call('/api/notes', {
      method: 'POST',
      cookie: sessionCookie,
      body: { title: 'Office note', content: 'New tarpaulin covers arrived.', tags: 'office' },
    });
    expect(created.status).toBe(201);
    const { note } = await json<{ note: { id: string } }>(created);
    const removed = await call(`/api/notes/${note.id}`, { method: 'DELETE', cookie: sessionCookie });
    expect(removed.status).toBe(200);
  });

  it('creates and updates content drafts', async () => {
    const created = await call('/api/drafts', {
      method: 'POST',
      cookie: sessionCookie,
      body: {
        platform: 'facebook',
        title: 'Eid logistics reminder',
        body: 'Book your home shifting early. Rate confirmed by owner: [RATE BY OWNER]',
        language: 'en',
      },
    });
    expect(created.status).toBe(201);
    const { draft } = await json<{ draft: { id: string; status: string } }>(created);
    expect(draft.status).toBe('draft');
    const updated = await json<{ draft: { status: string } }>(
      await call(`/api/drafts/${draft.id}`, { method: 'PATCH', cookie: sessionCookie, body: { status: 'ready' } }),
    );
    expect(updated.draft.status).toBe('ready');
  });
});

describe('briefings and export', () => {
  it('creates a scheduled briefing and exposes it in the API', async () => {
    await call('/api/tasks', {
      method: 'POST',
      cookie: sessionCookie,
      body: { title: 'Confirm tomorrow loading', dueAt: Date.now() + 6 * 60 * 60 * 1000 },
    });
    await runScheduledBriefing(env);
    const response = await call('/api/briefing', { cookie: sessionCookie });
    expect(response.status).toBe(200);
    const data = await json<{ briefing: { id: string; content: string; readAt: number | null } | null }>(response);
    expect(data.briefing).not.toBeNull();
    expect(data.briefing?.content).toContain('Munshi briefing');
    expect(data.briefing?.content).toContain('only you decide freight rates');
    expect(data.briefing?.content).toContain('Confirm tomorrow loading');

    const read = await call(`/api/briefing/${data.briefing!.id}/read`, {
      method: 'POST',
      cookie: sessionCookie,
    });
    expect(read.status).toBe(200);
  });

  it('exports all data as JSON', async () => {
    const response = await call('/api/export', { cookie: sessionCookie });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toContain('munshi-export-');
    const data = await json<Record<string, unknown>>(response);
    expect(Array.isArray(data.tasks)).toBe(true);
    expect(Array.isArray(data.leads)).toBe(true);
    expect(data.exportedAt).toBeTruthy();
  });

  it('returns JSON 404 for unknown API routes once signed in', async () => {
    const response = await call('/api/unknown', { cookie: sessionCookie });
    expect(response.status).toBe(404);
    expect((await json<{ error: string }>(response)).error).toBe('not_found');
  });
});

describe('ai tools', () => {
  it('never exposes a rate or price tool parameter', () => {
    for (const tool of TOOL_DECLARATIONS) {
      const names = Object.keys(tool.parameters.properties).map((key) => key.toLowerCase());
      for (const name of names) {
        expect(name).not.toContain('rate');
        expect(name).not.toContain('price');
      }
    }
  });

  it('searches business knowledge through a tool', async () => {
    const result = (await executeTool(env.DB, 'search_business_knowledge', { query: 'bilty verification' })) as {
      results: Array<{ title: string }>;
    };
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results.some((entry) => entry.title.includes('bilty') || entry.title.includes('Bilty'))).toBe(true);
  });

  it('creates and completes a task through tools', async () => {
    const created = (await executeTool(env.DB, 'create_task', {
      title: 'Send bilty photo to customer',
      due_date: '2026-12-20',
      priority: 'high',
    })) as { ok: boolean; task: { id: string; due_at: string } };
    expect(created.ok).toBe(true);
    expect(created.task.due_at).toContain('2026-12-20');

    const completed = (await executeTool(env.DB, 'complete_task', { task_id: created.task.id })) as {
      ok: boolean;
      task: { status: string };
    };
    expect(completed.ok).toBe(true);
    expect(completed.task.status).toBe('done');
  });

  it('creates notes, leads and drafts through tools', async () => {
    const note = (await executeTool(env.DB, 'create_note', {
      title: 'Truck insurance renewal',
      content: 'Mazda insurance renews in March.',
      tags: 'fleet',
    })) as { ok: boolean; note: { title: string } };
    expect(note.ok).toBe(true);

    const lead = (await executeTool(env.DB, 'create_lead', {
      name: 'Bilal Rice Mills',
      origin: 'Sheikhupura',
      destination: 'Quetta',
      goods: 'Rice bags',
      tonnage: '16',
      rate: 12345,
    })) as { ok: boolean; lead: { id: string; status: string; rate?: unknown } };
    expect(lead.ok).toBe(true);
    expect(lead.lead.status).toBe('new');
    expect(lead.lead.rate).toBeUndefined();

    const updated = (await executeTool(env.DB, 'update_lead_status', {
      lead_id: lead.lead.id,
      status: 'contacted',
    })) as { ok: boolean; lead: { status: string } };
    expect(updated.lead.status).toBe('contacted');

    const draft = (await executeTool(env.DB, 'save_content_draft', {
      platform: 'facebook',
      title: 'Winter home shifting',
      body: 'Planning a winter move? Book early. Rate: [RATE BY OWNER]',
      language: 'en',
    })) as { ok: boolean; draft: { platform: string; status: string } };
    expect(draft.ok).toBe(true);
    expect(draft.draft.platform).toBe('facebook');
    expect(draft.draft.status).toBe('draft');
  });

  it('returns a compact workspace summary', async () => {
    const result = (await executeTool(env.DB, 'get_workspace_summary', {})) as {
      counts: { tasks: number; leads: number; knowledge: number };
      open_tasks: unknown[];
    };
    expect(result.counts.knowledge).toBeGreaterThan(0);
    expect(Array.isArray(result.open_tasks)).toBe(true);
  });

  it('handles unknown tools gracefully', async () => {
    const result = (await executeTool(env.DB, 'delete_everything', {})) as { ok: boolean; error: string };
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Unknown tool');
  });
});
