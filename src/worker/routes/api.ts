import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Bootstrap, Language } from '../../shared/types';
import { handleLogin, handleLogout, handleSession, requireAuth } from '../auth';
import {
  addMessage,
  createBriefing,
  createChat,
  createDraft,
  createKnowledge,
  createLead,
  createNote,
  createTask,
  deleteChat,
  deleteKnowledge,
  deleteNote,
  exportAll,
  getChat,
  getCounts,
  getLatestBriefing,
  getMessages,
  getTask,
  listChats,
  listDrafts,
  listKnowledge,
  listLeads,
  listNotes,
  listTasks,
  markBriefingRead,
  normalizeLeadStatus,
  searchKnowledge,
  updateDraft,
  updateLead,
  updateTask,
} from '../db';
import type { Env } from '../env';
import { AiNotConfiguredError, AiRequestError, runAssistant } from '../ai/gemini';
import {
  DriverDostError,
  getDriverDostStatus,
  getDriverDostSummary,
} from '../driverDost';
import { asNumber, asString, now } from '../utils';

type App = Hono<{ Bindings: Env }>;

const PUBLIC_PATHS = new Set([
  '/api/health',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/session',
]);

function normalizeLanguage(value: unknown): Language {
  return value === 'ur' || value === 'roman' ? value : 'en';
}

async function readBody(c: Context<{ Bindings: Env }>): Promise<Record<string, unknown>> {
  try {
    const data = (await c.req.json()) as unknown;
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function driverDostToken(c: Context<{ Bindings: Env }>): string {
  const raw = c.req.header('x-driver-dost-token') ?? '';
  const token = raw.trim();
  return token.length > 0 && token.length <= 8192 ? token : '';
}

function driverDostErrorResponse(c: Context<{ Bindings: Env }>, error: unknown) {
  if (error instanceof DriverDostError) {
    const status = error.status === 401 || error.status === 403 ? error.status : 502;
    return errorJson(c, status, error.code, error.message);
  }
  console.error('driver dost error', error);
  return errorJson(c, 502, 'driver_dost_error', 'Could not read Driver Dost right now. Please try again.');
}

function errorJson(
  c: Context<{ Bindings: Env }>,
  status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502 | 503,
  error: string,
  message: string,
) {
  return c.json({ error, message }, status);
}

export function registerApi(app: App): void {
  app.get('/api/health', (c) =>
    c.json({ ok: true, app: 'Munshi', time: new Date().toISOString() }),
  );

  app.post('/api/auth/login', (c) => handleLogin(c));
  app.post('/api/auth/logout', (c) => handleLogout(c));
  app.get('/api/auth/session', (c) => handleSession(c));

  app.use('/api/*', async (c, next) => {
    if (PUBLIC_PATHS.has(c.req.path)) return next();
    return requireAuth(c, next);
  });

  app.get('/api/bootstrap', async (c) => {
    const [counts, latestBriefing, chats] = await Promise.all([
      getCounts(c.env.DB),
      getLatestBriefing(c.env.DB),
      listChats(c.env.DB, 30),
    ]);
    const payload: Bootstrap = {
      appName: c.env.APP_NAME || 'Munshi',
      authenticated: true,
      aiConfigured: Boolean(c.env.GEMINI_API_KEY) || c.env.DEV_FAKE_AI === 'true',
      counts,
      latestBriefing,
      chats,
    };
    return c.json(payload);
  });

  // ---------- Chats ----------
  app.get('/api/chats', async (c) => c.json({ chats: await listChats(c.env.DB, 50) }));

  app.get('/api/chats/:id', async (c) => {
    const chat = await getChat(c.env.DB, c.req.param('id'));
    if (!chat) return errorJson(c, 404, 'not_found', 'Chat not found.');
    const messages = await getMessages(c.env.DB, chat.id, 100);
    return c.json({ chat, messages });
  });

  app.delete('/api/chats/:id', async (c) => {
    await deleteChat(c.env.DB, c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/api/chat', async (c) => {
    const body = await readBody(c);
    const message = asString(body.message, 6000);
    if (!message) return errorJson(c, 400, 'bad_request', 'Write a message first.');
    const language = normalizeLanguage(body.language);
    const requestedChatId = asString(body.chatId, 100);

    let chat = requestedChatId ? await getChat(c.env.DB, requestedChatId) : null;
    if (!chat) {
      chat = await createChat(c.env.DB, message.slice(0, 60));
    }

    await addMessage(c.env.DB, chat.id, 'user', message);
    const history = await getMessages(c.env.DB, chat.id, 30);

    try {
      const result = await runAssistant(c.env, history, language, {
        driverDostToken: driverDostToken(c) || undefined,
      });
      await addMessage(c.env.DB, chat.id, 'assistant', result.text, {
        toolCalls: result.toolCalls,
      });
      return c.json({ chatId: chat.id, reply: result.text, toolCalls: result.toolCalls });
    } catch (error) {
      if (error instanceof AiNotConfiguredError) {
        return errorJson(c, 503, 'ai_not_configured', error.message);
      }
      if (error instanceof AiRequestError) {
        return errorJson(c, error.status as 429 | 502, 'ai_error', error.message);
      }
      console.error('chat error', error);
      return errorJson(c, 500, 'server_error', 'Munshi could not reply just now. Please try again.');
    }
  });

  // ---------- Driver Dost (read-only) ----------
  app.get('/api/driver-dost/status', async (c) => {
    const token = driverDostToken(c);
    if (!token) return c.json({ connected: false });
    try {
      const status = await getDriverDostStatus(token);
      return c.json(status);
    } catch (error) {
      return driverDostErrorResponse(c, error);
    }
  });

  app.get('/api/driver-dost/summary', async (c) => {
    const token = driverDostToken(c);
    if (!token) {
      return errorJson(
        c,
        400,
        'not_connected',
        'Driver Dost is not connected. Connect it in Settings first.',
      );
    }
    try {
      const summary = await getDriverDostSummary(token, { fresh: c.req.query('fresh') === '1' });
      return c.json({ summary });
    } catch (error) {
      return driverDostErrorResponse(c, error);
    }
  });

  // ---------- Tasks ----------
  app.get('/api/tasks', async (c) => {
    const status = c.req.query('status');
    const tasks = await listTasks(c.env.DB, status === 'open' || status === 'done' ? status : undefined);
    return c.json({ tasks });
  });

  app.post('/api/tasks', async (c) => {
    const body = await readBody(c);
    const title = asString(body.title, 240);
    if (!title) return errorJson(c, 400, 'bad_request', 'Task title is required.');
    const task = await createTask(c.env.DB, {
      title,
      notes: asString(body.notes, 2000),
      dueAt: asNumber(body.dueAt),
      remindAt: asNumber(body.remindAt),
      priority: body.priority === 'high' || body.priority === 'low' ? body.priority : 'normal',
      category: body.category === 'personal' ? 'personal' : 'work',
    });
    return c.json({ task }, 201);
  });

  app.patch('/api/tasks/:id', async (c) => {
    const body = await readBody(c);
    const existing = await getTask(c.env.DB, c.req.param('id'));
    if (!existing) return errorJson(c, 404, 'not_found', 'Task not found.');
    const task = await updateTask(c.env.DB, existing.id, {
      title: body.title !== undefined ? asString(body.title, 240) || existing.title : existing.title,
      notes: body.notes !== undefined ? asString(body.notes, 2000) : existing.notes,
      dueAt: body.dueAt !== undefined ? asNumber(body.dueAt) : existing.dueAt,
      remindAt: body.remindAt !== undefined ? asNumber(body.remindAt) : existing.remindAt,
      status: body.status === 'done' || body.status === 'open' ? body.status : existing.status,
      priority:
        body.priority === 'high' || body.priority === 'low' || body.priority === 'normal'
          ? body.priority
          : existing.priority,
      category:
        body.category === 'personal' || body.category === 'work' ? body.category : existing.category,
    });
    return c.json({ task });
  });

  // ---------- Notes ----------
  app.get('/api/notes', async (c) => c.json({ notes: await listNotes(c.env.DB) }));

  app.post('/api/notes', async (c) => {
    const body = await readBody(c);
    const title = asString(body.title, 200);
    const content = asString(body.content, 6000);
    if (!title || !content) return errorJson(c, 400, 'bad_request', 'Title and content are required.');
    const note = await createNote(c.env.DB, { title, content, tags: asString(body.tags, 300) });
    return c.json({ note }, 201);
  });

  app.delete('/api/notes/:id', async (c) => {
    await deleteNote(c.env.DB, c.req.param('id'));
    return c.json({ ok: true });
  });

  // ---------- Leads ----------
  app.get('/api/leads', async (c) => c.json({ leads: await listLeads(c.env.DB) }));

  app.post('/api/leads', async (c) => {
    const body = await readBody(c);
    const name = asString(body.name, 160);
    if (!name) return errorJson(c, 400, 'bad_request', 'Lead name is required.');
    const lead = await createLead(c.env.DB, {
      name,
      phone: asString(body.phone, 40),
      origin: asString(body.origin, 120),
      destination: asString(body.destination, 120),
      goods: asString(body.goods, 200),
      tonnage: asString(body.tonnage, 60),
      status: normalizeLeadStatus(body.status),
      nextFollowUp: asNumber(body.nextFollowUp),
      notes: asString(body.notes, 2000),
    });
    return c.json({ lead }, 201);
  });

  app.patch('/api/leads/:id', async (c) => {
    const body = await readBody(c);
    const leadId = c.req.param('id');
    const patch: Parameters<typeof updateLead>[2] = {};
    if (body.name !== undefined) patch.name = asString(body.name, 160);
    if (body.phone !== undefined) patch.phone = asString(body.phone, 40);
    if (body.origin !== undefined) patch.origin = asString(body.origin, 120);
    if (body.destination !== undefined) patch.destination = asString(body.destination, 120);
    if (body.goods !== undefined) patch.goods = asString(body.goods, 200);
    if (body.tonnage !== undefined) patch.tonnage = asString(body.tonnage, 60);
    if (body.status !== undefined) patch.status = normalizeLeadStatus(body.status);
    if (body.nextFollowUp !== undefined) patch.nextFollowUp = asNumber(body.nextFollowUp);
    if (body.notes !== undefined) patch.notes = asString(body.notes, 2000);
    const lead = await updateLead(c.env.DB, leadId, patch);
    if (!lead) return errorJson(c, 404, 'not_found', 'Lead not found.');
    return c.json({ lead });
  });

  // ---------- Content drafts ----------
  app.get('/api/drafts', async (c) => c.json({ drafts: await listDrafts(c.env.DB) }));

  app.post('/api/drafts', async (c) => {
    const body = await readBody(c);
    const title = asString(body.title, 240);
    const draftBody = asString(body.body, 8000);
    if (!title || !draftBody) return errorJson(c, 400, 'bad_request', 'Title and body are required.');
    const draft = await createDraft(c.env.DB, {
      platform: asString(body.platform, 60) || 'general',
      title,
      body: draftBody,
      language: normalizeLanguage(body.language),
      status: body.status === 'ready' || body.status === 'published' ? body.status : 'draft',
    });
    return c.json({ draft }, 201);
  });

  app.patch('/api/drafts/:id', async (c) => {
    const body = await readBody(c);
    const patch: Parameters<typeof updateDraft>[2] = {};
    if (body.platform !== undefined) patch.platform = asString(body.platform, 60) || 'general';
    if (body.title !== undefined) patch.title = asString(body.title, 240);
    if (body.body !== undefined) patch.body = asString(body.body, 8000);
    if (body.language !== undefined) patch.language = normalizeLanguage(body.language);
    if (body.status === 'draft' || body.status === 'ready' || body.status === 'published') {
      patch.status = body.status;
    }
    const draft = await updateDraft(c.env.DB, c.req.param('id'), patch);
    if (!draft) return errorJson(c, 404, 'not_found', 'Draft not found.');
    return c.json({ draft });
  });

  // ---------- Knowledge ----------
  app.get('/api/knowledge', async (c) => {
    const q = asString(c.req.query('q'), 200);
    const entries = q ? await searchKnowledge(c.env.DB, q, 20) : await listKnowledge(c.env.DB, 200);
    return c.json({ knowledge: entries });
  });

  app.post('/api/knowledge', async (c) => {
    const body = await readBody(c);
    const title = asString(body.title, 200);
    const content = asString(body.content, 8000);
    if (!title || !content) return errorJson(c, 400, 'bad_request', 'Title and content are required.');
    const entry = await createKnowledge(c.env.DB, {
      title,
      content,
      tags: asString(body.tags, 300),
      source: asString(body.source, 100) || 'manual',
    });
    return c.json({ knowledge: entry }, 201);
  });

  app.delete('/api/knowledge/:id', async (c) => {
    await deleteKnowledge(c.env.DB, c.req.param('id'));
    return c.json({ ok: true });
  });

  // ---------- Briefing ----------
  app.get('/api/briefing', async (c) => c.json({ briefing: await getLatestBriefing(c.env.DB) }));

  app.post('/api/briefing/:id/read', async (c) => {
    await markBriefingRead(c.env.DB, c.req.param('id'));
    return c.json({ ok: true });
  });

  // ---------- Export ----------
  app.get('/api/export', async (c) => {
    const data = await exportAll(c.env.DB);
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="munshi-export-${new Date()
          .toISOString()
          .slice(0, 10)}.json"`,
      },
    });
  });
}

export function buildBriefingText(args: {
  tasks: Awaited<ReturnType<typeof listTasks>>;
  leads: Awaited<ReturnType<typeof listLeads>>;
  counts: Awaited<ReturnType<typeof getCounts>>;
}): string {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const endOfTomorrow = startOfToday.getTime() + 2 * 24 * 60 * 60 * 1000;

  const dueTasks = args.tasks.filter(
    (task) => task.status === 'open' && task.dueAt !== null && task.dueAt < endOfTomorrow,
  );
  const activeLeads = args.leads.filter((lead) => !['delivered', 'lost'].includes(lead.status));
  const followUps = activeLeads.filter(
    (lead) => lead.nextFollowUp !== null && lead.nextFollowUp < endOfTomorrow,
  );

  const lines: string[] = [
    'Assalam-o-Alaikum Zahdan. Here is your Munshi briefing.',
    '',
    `Open tasks: ${args.counts.tasks} · Active leads: ${activeLeads.length} · Drafts: ${args.counts.drafts}`,
  ];
  if (dueTasks.length > 0) {
    lines.push('', 'Tasks to handle:');
    for (const task of dueTasks.slice(0, 6)) lines.push(`• ${task.title} (${task.category})`);
  } else {
    lines.push('', 'No tasks are due today. Add one if something is on your mind.');
  }
  if (followUps.length > 0) {
    lines.push('', 'Leads to follow up:');
    for (const lead of followUps.slice(0, 6)) {
      const route = [lead.origin, lead.destination].filter(Boolean).join(' → ');
      lines.push(`• ${lead.name}${route ? ` — ${route}` : ''} (${lead.status})`);
    }
  } else if (activeLeads.length > 0) {
    lines.push('', `You have ${activeLeads.length} active lead(s). Ask me "list leads" to review them.`);
  }
  lines.push(
    '',
    'Reminder: only you decide freight rates. Munshi drafts; you approve and send.',
  );
  return lines.join('\n');
}

export async function runScheduledBriefing(env: Env): Promise<void> {
  const [tasks, leads, counts] = await Promise.all([
    listTasks(env.DB),
    listLeads(env.DB),
    getCounts(env.DB),
  ]);
  const content = buildBriefingText({ tasks, leads, counts });
  await createBriefing(env.DB, content);
  console.log(`Munshi briefing created at ${new Date(now()).toISOString()}`);
}
