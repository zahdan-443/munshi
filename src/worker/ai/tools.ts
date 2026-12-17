import type { LeadStatus } from '../../shared/types';
import {
  createDraft,
  createLead,
  createNote,
  createTask,
  getCounts,
  listDrafts,
  listLeads,
  listNotes,
  listTasks,
  normalizeLeadStatus,
  searchKnowledge,
  updateLead,
  updateTask,
} from '../db';
import { asString, truncate } from '../utils';

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: {
    type: 'OBJECT';
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
  };
}

export const TOOL_DECLARATIONS: ToolDeclaration[] = [
  {
    name: 'search_business_knowledge',
    description:
      'Search Munshi business knowledge (company profile, fleet, services, routes, policies, Driver Dost). Use it before answering business questions.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'What to search for, e.g. "8 ton truck" or "bilty verification".' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_workspace_summary',
    description: 'Get a quick summary of open tasks, active leads, notes and content drafts saved in Munshi.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'create_task',
    description: 'Create a work or personal task/reminder in Munshi.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Short task title.' },
        notes: { type: 'STRING', description: 'Optional extra details.' },
        due_date: { type: 'STRING', description: 'Optional due date/time in ISO format, e.g. 2026-12-18 or 2026-12-18T10:00:00+05:00.' },
        category: { type: 'STRING', description: 'work or personal. Defaults to work.' },
        priority: { type: 'STRING', description: 'low, normal or high. Defaults to normal.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks',
    description: 'List tasks in Munshi. Use status open or done, or omit for all.',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: { type: 'STRING', description: 'open or done.' },
      },
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a task as done.',
    parameters: {
      type: 'OBJECT',
      properties: {
        task_id: { type: 'STRING', description: 'The task id from list_tasks or create_task.' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'create_note',
    description: 'Save a note in Munshi (a fact, preference, idea or reference the owner wants remembered).',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Note title.' },
        content: { type: 'STRING', description: 'Full note content.' },
        tags: { type: 'STRING', description: 'Optional comma-separated tags.' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'search_notes',
    description: 'Search saved notes by keyword. Omit the query to list recent notes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Keyword to search for.' },
      },
    },
  },
  {
    name: 'create_lead',
    description:
      'Save a potential customer or growth lead in Munshi. Do NOT include or guess any freight rate.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Customer or lead name.' },
        phone: { type: 'STRING', description: 'Phone/WhatsApp number if given.' },
        origin: { type: 'STRING', description: 'Pickup city/area.' },
        destination: { type: 'STRING', description: 'Drop city/area.' },
        goods: { type: 'STRING', description: 'Goods/cargo description.' },
        tonnage: { type: 'STRING', description: 'Weight/tonnage if given.' },
        status: { type: 'STRING', description: 'new, contacted, quoted, booked, delivered or lost. Defaults to new.' },
        next_follow_up: { type: 'STRING', description: 'Optional follow-up date/time in ISO format.' },
        notes: { type: 'STRING', description: 'Any other details.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'list_leads',
    description: 'List saved leads, optionally filtered by status (new, contacted, quoted, booked, delivered, lost).',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: { type: 'STRING', description: 'Lead status filter.' },
      },
    },
  },
  {
    name: 'update_lead_status',
    description: 'Change the pipeline status of a saved lead.',
    parameters: {
      type: 'OBJECT',
      properties: {
        lead_id: { type: 'STRING', description: 'Lead id from list_leads or create_lead.' },
        status: { type: 'STRING', description: 'new, contacted, quoted, booked, delivered or lost.' },
      },
      required: ['lead_id', 'status'],
    },
  },
  {
    name: 'save_content_draft',
    description:
      'Save a marketing content draft (Facebook post, YouTube idea/script, SEO page outline, promo message, etc.) for the owner to review. Never include a guessed rate; use [RATE BY OWNER] if a rate is needed.',
    parameters: {
      type: 'OBJECT',
      properties: {
        platform: { type: 'STRING', description: 'facebook, youtube, seo, general, etc.' },
        title: { type: 'STRING', description: 'Draft title.' },
        body: { type: 'STRING', description: 'Full draft text.' },
        language: { type: 'STRING', description: 'en, ur or roman.' },
        status: { type: 'STRING', description: 'draft, ready or published. Defaults to draft.' },
      },
      required: ['title', 'body'],
    },
  },
  {
    name: 'list_content_drafts',
    description: 'List saved content drafts.',
    parameters: { type: 'OBJECT', properties: {} },
  },
];

const MAX_TOOL_RESULT_CHARS = 6000;

function compact(value: unknown): unknown {
  const json = JSON.stringify(value);
  if (json.length <= MAX_TOOL_RESULT_CHARS) return value;
  if (typeof value === 'object' && value !== null) {
    return { truncated: true, preview: json.slice(0, MAX_TOOL_RESULT_CHARS) };
  }
  return truncate(json, MAX_TOOL_RESULT_CHARS);
}

function parseDateArg(value: unknown): number | null {
  const text = asString(value, 60);
  if (!text) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const parsed = Date.parse(dateOnly ? `${text}T09:00:00+05:00` : text);
  return Number.isFinite(parsed) ? parsed : null;
}

function leadStatus(value: unknown): LeadStatus | undefined {
  const allowed: LeadStatus[] = ['new', 'contacted', 'quoted', 'booked', 'delivered', 'lost'];
  return allowed.includes(value as LeadStatus) ? (value as LeadStatus) : undefined;
}

function summarizeTask(task: Awaited<ReturnType<typeof createTask>>) {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    category: task.category,
    due_at: task.dueAt ? new Date(task.dueAt).toISOString() : null,
  };
}

export async function executeTool(
  db: D1Database,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case 'search_business_knowledge': {
      const query = asString(args.query, 300);
      const entries = await searchKnowledge(db, query, 5);
      return {
        query,
        results: entries.map((entry) => ({
          title: entry.title,
          content: entry.content,
          tags: entry.tags,
          source: entry.source,
        })),
      };
    }

    case 'get_workspace_summary': {
      const [counts, tasks, leads, notes, drafts] = await Promise.all([
        getCounts(db),
        listTasks(db, 'open'),
        listLeads(db),
        listNotes(db),
        listDrafts(db),
      ]);
      return compact({
        counts,
        open_tasks: tasks.slice(0, 8).map(summarizeTask),
        active_leads: leads
          .filter((lead) => !['delivered', 'lost'].includes(lead.status))
          .slice(0, 8)
          .map((lead) => ({
            id: lead.id,
            name: lead.name,
            origin: lead.origin,
            destination: lead.destination,
            status: lead.status,
            next_follow_up: lead.nextFollowUp ? new Date(lead.nextFollowUp).toISOString() : null,
          })),
        recent_notes: notes.slice(0, 5).map((note) => ({ id: note.id, title: note.title })),
        recent_drafts: drafts.slice(0, 5).map((draft) => ({ id: draft.id, title: draft.title, platform: draft.platform })),
      });
    }

    case 'create_task': {
      const title = asString(args.title, 240);
      if (!title) return { ok: false, error: 'A task title is required.' };
      const task = await createTask(db, {
        title,
        notes: asString(args.notes, 2000),
        dueAt: parseDateArg(args.due_date),
        category: args.category === 'personal' ? 'personal' : 'work',
        priority:
          args.priority === 'high' || args.priority === 'low' ? args.priority : 'normal',
      });
      return { ok: true, task: summarizeTask(task) };
    }

    case 'list_tasks': {
      const status = args.status === 'done' || args.status === 'open' ? args.status : undefined;
      const tasks = await listTasks(db, status);
      return { tasks: tasks.slice(0, 30).map(summarizeTask) };
    }

    case 'complete_task': {
      const taskId = asString(args.task_id, 120);
      const updated = await updateTask(db, taskId, { status: 'done' });
      if (!updated) return { ok: false, error: 'Task not found.' };
      return { ok: true, task: summarizeTask(updated) };
    }

    case 'create_note': {
      const title = asString(args.title, 200);
      const content = asString(args.content, 5000);
      if (!title || !content) return { ok: false, error: 'Title and content are required.' };
      const note = await createNote(db, { title, content, tags: asString(args.tags, 300) });
      return { ok: true, note: { id: note.id, title: note.title, tags: note.tags } };
    }

    case 'search_notes': {
      const query = asString(args.query, 200).toLowerCase();
      const notes = await listNotes(db);
      const matching = query
        ? notes.filter((note) =>
            `${note.title} ${note.content} ${note.tags}`.toLowerCase().includes(query),
          )
        : notes;
      return {
        notes: matching.slice(0, 15).map((note) => ({
          id: note.id,
          title: note.title,
          content: truncate(note.content, 600),
          tags: note.tags,
        })),
      };
    }

    case 'create_lead': {
      const leadName = asString(args.name, 160);
      if (!leadName) return { ok: false, error: 'A lead name is required.' };
      const lead = await createLead(db, {
        name: leadName,
        phone: asString(args.phone, 40),
        origin: asString(args.origin, 120),
        destination: asString(args.destination, 120),
        goods: asString(args.goods, 200),
        tonnage: asString(args.tonnage, 60),
        status: leadStatus(args.status) ?? 'new',
        nextFollowUp: parseDateArg(args.next_follow_up),
        notes: asString(args.notes, 2000),
      });
      return {
        ok: true,
        lead: {
          id: lead.id,
          name: lead.name,
          origin: lead.origin,
          destination: lead.destination,
          status: lead.status,
          next_follow_up: lead.nextFollowUp ? new Date(lead.nextFollowUp).toISOString() : null,
          rate_note: 'Rates are decided only by the owner.',
        },
      };
    }

    case 'list_leads': {
      const filterStatus = leadStatus(args.status);
      const leads = await listLeads(db);
      const filtered = filterStatus ? leads.filter((lead) => lead.status === filterStatus) : leads;
      return {
        leads: filtered.slice(0, 30).map((lead) => ({
          id: lead.id,
          name: lead.name,
          origin: lead.origin,
          destination: lead.destination,
          goods: lead.goods,
          tonnage: lead.tonnage,
          status: lead.status,
          next_follow_up: lead.nextFollowUp ? new Date(lead.nextFollowUp).toISOString() : null,
          notes: truncate(lead.notes, 300),
        })),
      };
    }

    case 'update_lead_status': {
      const leadId = asString(args.lead_id, 120);
      const nextStatus = normalizeLeadStatus(args.status);
      const updated = await updateLead(db, leadId, { status: nextStatus });
      if (!updated) return { ok: false, error: 'Lead not found.' };
      return { ok: true, lead: { id: updated.id, name: updated.name, status: updated.status } };
    }

    case 'save_content_draft': {
      const title = asString(args.title, 240);
      const body = asString(args.body, 8000);
      if (!title || !body) return { ok: false, error: 'Title and body are required.' };
      const language = args.language === 'ur' || args.language === 'roman' ? args.language : 'en';
      const status =
        args.status === 'ready' || args.status === 'published' ? args.status : 'draft';
      const draft = await createDraft(db, {
        platform: asString(args.platform, 60) || 'general',
        title,
        body,
        language,
        status,
      });
      return { ok: true, draft: { id: draft.id, title: draft.title, platform: draft.platform, status: draft.status } };
    }

    case 'list_content_drafts': {
      const drafts = await listDrafts(db);
      return {
        drafts: drafts.slice(0, 20).map((draft) => ({
          id: draft.id,
          platform: draft.platform,
          title: draft.title,
          language: draft.language,
          status: draft.status,
        })),
      };
    }

    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}
