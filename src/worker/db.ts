import type {
  Briefing,
  Chat,
  ChatSummary,
  Draft,
  KnowledgeEntry,
  Lead,
  LeadStatus,
  Message,
  Note,
  Task,
} from '../shared/types';
import { newId, now, truncate } from './utils';

type Row = Record<string, unknown>;

const toTask = (row: Row): Task => ({
  id: String(row.id),
  title: String(row.title),
  notes: String(row.notes ?? ''),
  dueAt: row.due_at == null ? null : Number(row.due_at),
  remindAt: row.remind_at == null ? null : Number(row.remind_at),
  status: row.status === 'done' ? 'done' : 'open',
  priority: row.priority === 'high' || row.priority === 'low' ? row.priority : 'normal',
  category: row.category === 'personal' ? 'personal' : 'work',
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

const toNote = (row: Row): Note => ({
  id: String(row.id),
  title: String(row.title),
  content: String(row.content),
  tags: String(row.tags ?? ''),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

const toLead = (row: Row): Lead => ({
  id: String(row.id),
  name: String(row.name),
  phone: String(row.phone ?? ''),
  origin: String(row.origin ?? ''),
  destination: String(row.destination ?? ''),
  goods: String(row.goods ?? ''),
  tonnage: String(row.tonnage ?? ''),
  status: String(row.status ?? 'new') as LeadStatus,
  nextFollowUp: row.next_follow_up == null ? null : Number(row.next_follow_up),
  notes: String(row.notes ?? ''),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

const toDraft = (row: Row): Draft => ({
  id: String(row.id),
  platform: String(row.platform ?? 'general'),
  title: String(row.title),
  body: String(row.body),
  language: row.language === 'ur' || row.language === 'roman' ? row.language : 'en',
  status:
    row.status === 'ready' || row.status === 'published' ? row.status : 'draft',
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

const toKnowledge = (row: Row): KnowledgeEntry => ({
  id: String(row.id),
  title: String(row.title),
  content: String(row.content),
  tags: String(row.tags ?? ''),
  source: String(row.source ?? 'manual'),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

const toBriefing = (row: Row): Briefing => ({
  id: String(row.id),
  content: String(row.content),
  createdAt: Number(row.created_at),
  readAt: row.read_at == null ? null : Number(row.read_at),
});

const toMessage = (row: Row): Message => ({
  id: String(row.id),
  chatId: String(row.chat_id),
  role: row.role === 'assistant' ? 'assistant' : row.role === 'system' ? 'system' : 'user',
  content: String(row.content),
  createdAt: Number(row.created_at),
  meta: row.meta == null ? null : String(row.meta),
});

const toChat = (row: Row): Chat => ({
  id: String(row.id),
  title: String(row.title),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

export async function getCounts(db: D1Database): Promise<{
  tasks: number;
  notes: number;
  leads: number;
  drafts: number;
  knowledge: number;
}> {
  const [tasks, notes, leads, drafts, knowledge] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'open'").first<{ n: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM notes').first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM leads WHERE status NOT IN ('delivered', 'lost')")
      .first<{ n: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM drafts').first<{ n: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM knowledge').first<{ n: number }>(),
  ]);
  return {
    tasks: Number(tasks?.n ?? 0),
    notes: Number(notes?.n ?? 0),
    leads: Number(leads?.n ?? 0),
    drafts: Number(drafts?.n ?? 0),
    knowledge: Number(knowledge?.n ?? 0),
  };
}

export async function listChats(db: D1Database, limit = 30): Promise<ChatSummary[]> {
  const result = await db
    .prepare(
      `SELECT c.*, (
         SELECT m.content FROM messages m
         WHERE m.chat_id = c.id
         ORDER BY m.created_at DESC LIMIT 1
       ) AS last_message
       FROM chats c
       ORDER BY c.updated_at DESC
       LIMIT ?`,
    )
    .bind(limit)
    .all<Row>();
  return result.results.map((row) => ({
    ...toChat(row),
    lastMessage: row.last_message == null ? undefined : truncate(String(row.last_message), 120),
  }));
}

export async function createChat(db: D1Database, title: string): Promise<Chat> {
  const timestamp = now();
  const chat: Chat = {
    id: newId('chat'),
    title: truncate(title || 'New chat', 80),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db
    .prepare('INSERT INTO chats (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .bind(chat.id, chat.title, chat.createdAt, chat.updatedAt)
    .run();
  return chat;
}

export async function getChat(db: D1Database, chatId: string): Promise<Chat | null> {
  const row = await db.prepare('SELECT * FROM chats WHERE id = ?').bind(chatId).first<Row>();
  return row ? toChat(row) : null;
}

export async function touchChat(db: D1Database, chatId: string): Promise<void> {
  await db
    .prepare('UPDATE chats SET updated_at = ? WHERE id = ?')
    .bind(now(), chatId)
    .run();
}

export async function deleteChat(db: D1Database, chatId: string): Promise<void> {
  await db.prepare('DELETE FROM messages WHERE chat_id = ?').bind(chatId).run();
  await db.prepare('DELETE FROM chats WHERE id = ?').bind(chatId).run();
}

export async function addMessage(
  db: D1Database,
  chatId: string,
  role: Message['role'],
  content: string,
  meta?: unknown,
): Promise<Message> {
  const message: Message = {
    id: newId('msg'),
    chatId,
    role,
    content,
    createdAt: now(),
    meta: meta === undefined ? null : JSON.stringify(meta),
  };
  await db
    .prepare(
      'INSERT INTO messages (id, chat_id, role, content, created_at, meta) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(
      message.id,
      message.chatId,
      message.role,
      message.content,
      message.createdAt,
      message.meta,
    )
    .run();
  await touchChat(db, chatId);
  return message;
}

export async function getMessages(
  db: D1Database,
  chatId: string,
  limit = 40,
): Promise<Message[]> {
  const result = await db
    .prepare(
      `SELECT * FROM (
         SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at DESC LIMIT ?
       ) ORDER BY created_at ASC`,
    )
    .bind(chatId, limit)
    .all<Row>();
  return result.results.map(toMessage);
}

export async function listTasks(db: D1Database, status?: 'open' | 'done'): Promise<Task[]> {
  const where = status ? 'WHERE status = ?' : '';
  const statement = db.prepare(
    `SELECT * FROM tasks ${where}
     ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END,
              CASE WHEN due_at IS NULL THEN 1 ELSE 0 END,
              due_at ASC, created_at DESC
     LIMIT 200`,
  );
  const result = status ? await statement.bind(status).all<Row>() : await statement.all<Row>();
  return result.results.map(toTask);
}

export async function createTask(
  db: D1Database,
  input: {
    title: string;
    notes?: string;
    dueAt?: number | null;
    remindAt?: number | null;
    priority?: Task['priority'];
    category?: Task['category'];
  },
): Promise<Task> {
  const timestamp = now();
  const task: Task = {
    id: newId('task'),
    title: truncate(input.title.trim(), 240),
    notes: (input.notes ?? '').trim(),
    dueAt: input.dueAt ?? null,
    remindAt: input.remindAt ?? null,
    status: 'open',
    priority: input.priority === 'high' || input.priority === 'low' ? input.priority : 'normal',
    category: input.category === 'personal' ? 'personal' : 'work',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db
    .prepare(
      `INSERT INTO tasks (id, title, notes, due_at, remind_at, status, priority, category, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
    )
    .bind(
      task.id,
      task.title,
      task.notes,
      task.dueAt,
      task.remindAt,
      task.priority,
      task.category,
      task.createdAt,
      task.updatedAt,
    )
    .run();
  await audit(db, 'task.created', task.title);
  return task;
}

export async function getTask(db: D1Database, id: string): Promise<Task | null> {
  const row = await db.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first<Row>();
  return row ? toTask(row) : null;
}

export async function updateTask(
  db: D1Database,
  id: string,
  patch: Partial<Pick<Task, 'title' | 'notes' | 'dueAt' | 'remindAt' | 'status' | 'priority' | 'category'>>,
): Promise<Task | null> {
  const existing = await getTask(db, id);
  if (!existing) return null;
  const updated: Task = {
    ...existing,
    ...patch,
    updatedAt: now(),
  };
  await db
    .prepare(
      `UPDATE tasks SET title = ?, notes = ?, due_at = ?, remind_at = ?, status = ?, priority = ?, category = ?, updated_at = ? WHERE id = ?`,
    )
    .bind(
      updated.title,
      updated.notes,
      updated.dueAt,
      updated.remindAt,
      updated.status,
      updated.priority,
      updated.category,
      updated.updatedAt,
      id,
    )
    .run();
  return updated;
}

export async function listNotes(db: D1Database): Promise<Note[]> {
  const result = await db
    .prepare('SELECT * FROM notes ORDER BY updated_at DESC LIMIT 200')
    .all<Row>();
  return result.results.map(toNote);
}

export async function createNote(
  db: D1Database,
  input: { title: string; content: string; tags?: string },
): Promise<Note> {
  const timestamp = now();
  const note: Note = {
    id: newId('note'),
    title: truncate(input.title.trim(), 200),
    content: input.content.trim(),
    tags: (input.tags ?? '').trim().slice(0, 300),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db
    .prepare(
      'INSERT INTO notes (id, title, content, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(note.id, note.title, note.content, note.tags, note.createdAt, note.updatedAt)
    .run();
  await audit(db, 'note.created', note.title);
  return note;
}

export async function deleteNote(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM notes WHERE id = ?').bind(id).run();
}

export async function listLeads(db: D1Database): Promise<Lead[]> {
  const result = await db
    .prepare(
      `SELECT * FROM leads
       ORDER BY CASE WHEN status IN ('delivered', 'lost') THEN 1 ELSE 0 END,
                CASE WHEN next_follow_up IS NULL THEN 1 ELSE 0 END,
                next_follow_up ASC, updated_at DESC
       LIMIT 200`,
    )
    .all<Row>();
  return result.results.map(toLead);
}

const LEAD_STATUSES: LeadStatus[] = ['new', 'contacted', 'quoted', 'booked', 'delivered', 'lost'];

export function normalizeLeadStatus(value: unknown): LeadStatus {
  return LEAD_STATUSES.includes(value as LeadStatus) ? (value as LeadStatus) : 'new';
}

export async function createLead(
  db: D1Database,
  input: {
    name: string;
    phone?: string;
    origin?: string;
    destination?: string;
    goods?: string;
    tonnage?: string;
    status?: LeadStatus;
    nextFollowUp?: number | null;
    notes?: string;
  },
): Promise<Lead> {
  const timestamp = now();
  const lead: Lead = {
    id: newId('lead'),
    name: truncate(input.name.trim(), 160),
    phone: (input.phone ?? '').trim().slice(0, 40),
    origin: (input.origin ?? '').trim().slice(0, 120),
    destination: (input.destination ?? '').trim().slice(0, 120),
    goods: (input.goods ?? '').trim().slice(0, 200),
    tonnage: (input.tonnage ?? '').trim().slice(0, 60),
    status: normalizeLeadStatus(input.status),
    nextFollowUp: input.nextFollowUp ?? null,
    notes: (input.notes ?? '').trim().slice(0, 2000),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db
    .prepare(
      `INSERT INTO leads (id, name, phone, origin, destination, goods, tonnage, status, next_follow_up, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      lead.id,
      lead.name,
      lead.phone,
      lead.origin,
      lead.destination,
      lead.goods,
      lead.tonnage,
      lead.status,
      lead.nextFollowUp,
      lead.notes,
      lead.createdAt,
      lead.updatedAt,
    )
    .run();
  await audit(db, 'lead.created', lead.name);
  return lead;
}

export async function getLead(db: D1Database, id: string): Promise<Lead | null> {
  const row = await db.prepare('SELECT * FROM leads WHERE id = ?').bind(id).first<Row>();
  return row ? toLead(row) : null;
}

export async function updateLead(
  db: D1Database,
  id: string,
  patch: Partial<Pick<Lead, 'name' | 'phone' | 'origin' | 'destination' | 'goods' | 'tonnage' | 'status' | 'nextFollowUp' | 'notes'>>,
): Promise<Lead | null> {
  const existing = await getLead(db, id);
  if (!existing) return null;
  const updated: Lead = { ...existing, ...patch, updatedAt: now() };
  await db
    .prepare(
      `UPDATE leads SET name = ?, phone = ?, origin = ?, destination = ?, goods = ?, tonnage = ?, status = ?, next_follow_up = ?, notes = ?, updated_at = ? WHERE id = ?`,
    )
    .bind(
      updated.name,
      updated.phone,
      updated.origin,
      updated.destination,
      updated.goods,
      updated.tonnage,
      updated.status,
      updated.nextFollowUp,
      updated.notes,
      updated.updatedAt,
      id,
    )
    .run();
  return updated;
}

export async function listDrafts(db: D1Database): Promise<Draft[]> {
  const result = await db
    .prepare('SELECT * FROM drafts ORDER BY updated_at DESC LIMIT 200')
    .all<Row>();
  return result.results.map(toDraft);
}

export async function createDraft(
  db: D1Database,
  input: {
    platform?: string;
    title: string;
    body: string;
    language?: Draft['language'];
    status?: Draft['status'];
  },
): Promise<Draft> {
  const timestamp = now();
  const draft: Draft = {
    id: newId('draft'),
    platform: (input.platform || 'general').trim().slice(0, 60),
    title: truncate(input.title.trim(), 240),
    body: input.body.trim(),
    language: input.language === 'ur' || input.language === 'roman' ? input.language : 'en',
    status: input.status === 'ready' || input.status === 'published' ? input.status : 'draft',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db
    .prepare(
      'INSERT INTO drafts (id, platform, title, body, language, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      draft.id,
      draft.platform,
      draft.title,
      draft.body,
      draft.language,
      draft.status,
      draft.createdAt,
      draft.updatedAt,
    )
    .run();
  await audit(db, 'draft.created', draft.title);
  return draft;
}

export async function getDraft(db: D1Database, id: string): Promise<Draft | null> {
  const row = await db.prepare('SELECT * FROM drafts WHERE id = ?').bind(id).first<Row>();
  return row ? toDraft(row) : null;
}

export async function updateDraft(
  db: D1Database,
  id: string,
  patch: Partial<Pick<Draft, 'platform' | 'title' | 'body' | 'language' | 'status'>>,
): Promise<Draft | null> {
  const existing = await getDraft(db, id);
  if (!existing) return null;
  const updated: Draft = { ...existing, ...patch, updatedAt: now() };
  await db
    .prepare(
      'UPDATE drafts SET platform = ?, title = ?, body = ?, language = ?, status = ?, updated_at = ? WHERE id = ?',
    )
    .bind(
      updated.platform,
      updated.title,
      updated.body,
      updated.language,
      updated.status,
      updated.updatedAt,
      id,
    )
    .run();
  return updated;
}

export async function listKnowledge(db: D1Database, limit = 100): Promise<KnowledgeEntry[]> {
  const result = await db
    .prepare('SELECT * FROM knowledge ORDER BY updated_at DESC LIMIT ?')
    .bind(limit)
    .all<Row>();
  return result.results.map(toKnowledge);
}

function searchTokens(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 2)
    .slice(0, 6);
}

export async function searchKnowledge(
  db: D1Database,
  query: string,
  limit = 5,
): Promise<KnowledgeEntry[]> {
  const tokens = searchTokens(query);
  if (tokens.length === 0) {
    const recent = await listKnowledge(db, Math.min(limit, 4));
    return recent;
  }
  const conditions = tokens
    .map(() => "lower(title || ' ' || content || ' ' || tags) LIKE ?")
    .join(' OR ');
  const values = tokens.map((token) => `%${token}%`);
  const result = await db
    .prepare(`SELECT * FROM knowledge WHERE ${conditions} ORDER BY updated_at DESC LIMIT ?`)
    .bind(...values, limit)
    .all<Row>();
  if (result.results.length > 0) return result.results.map(toKnowledge);

  // Fall back to recent entries when a word does not match (e.g. different language).
  const recent = await db
    .prepare('SELECT * FROM knowledge ORDER BY updated_at DESC LIMIT ?')
    .bind(Math.min(limit - 1, 4))
    .all<Row>();
  return recent.results.map(toKnowledge);
}

export async function getKnowledge(db: D1Database, id: string): Promise<KnowledgeEntry | null> {
  const row = await db.prepare('SELECT * FROM knowledge WHERE id = ?').bind(id).first<Row>();
  return row ? toKnowledge(row) : null;
}

export async function createKnowledge(
  db: D1Database,
  input: { title: string; content: string; tags?: string; source?: string },
): Promise<KnowledgeEntry> {
  const timestamp = now();
  const entry: KnowledgeEntry = {
    id: newId('know'),
    title: truncate(input.title.trim(), 200),
    content: input.content.trim(),
    tags: (input.tags ?? '').trim().slice(0, 300),
    source: (input.source ?? 'manual').trim().slice(0, 100),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db
    .prepare(
      'INSERT INTO knowledge (id, title, content, tags, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      entry.id,
      entry.title,
      entry.content,
      entry.tags,
      entry.source,
      entry.createdAt,
      entry.updatedAt,
    )
    .run();
  await audit(db, 'knowledge.created', entry.title);
  return entry;
}

export async function deleteKnowledge(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM knowledge WHERE id = ?').bind(id).run();
}

export async function getLatestBriefing(db: D1Database): Promise<Briefing | null> {
  const row = await db
    .prepare('SELECT * FROM briefings ORDER BY created_at DESC LIMIT 1')
    .first<Row>();
  return row ? toBriefing(row) : null;
}

export async function createBriefing(db: D1Database, content: string): Promise<Briefing> {
  const briefing: Briefing = {
    id: newId('brief'),
    content,
    createdAt: now(),
    readAt: null,
  };
  await db
    .prepare('INSERT INTO briefings (id, content, created_at, read_at) VALUES (?, ?, ?, NULL)')
    .bind(briefing.id, briefing.content, briefing.createdAt)
    .run();
  return briefing;
}

export async function markBriefingRead(db: D1Database, id: string): Promise<void> {
  await db.prepare('UPDATE briefings SET read_at = ? WHERE id = ?').bind(now(), id).run();
}

export async function audit(db: D1Database, action: string, detail: string): Promise<void> {
  try {
    await db
      .prepare('INSERT INTO audit_log (id, action, detail, created_at) VALUES (?, ?, ?, ?)')
      .bind(newId('audit'), action, truncate(detail, 500), now())
      .run();
  } catch {
    // Audit logging must never break the main action.
  }
}

export async function exportAll(db: D1Database): Promise<Record<string, unknown>> {
  const [tasks, notes, leads, drafts, knowledge, chats, briefings] = await Promise.all([
    listTasks(db),
    listNotes(db),
    listLeads(db),
    listDrafts(db),
    listKnowledge(db, 500),
    listChats(db, 200),
    db.prepare('SELECT * FROM briefings ORDER BY created_at DESC LIMIT 100').all<Row>(),
  ]);
  const messages: Record<string, Message[]> = {};
  for (const chat of chats) {
    messages[chat.id] = await getMessages(db, chat.id, 200);
  }
  return {
    exportedAt: new Date().toISOString(),
    tasks,
    notes,
    leads,
    drafts,
    knowledge,
    chats,
    messages,
    briefings: briefings.results.map(toBriefing),
  };
}
