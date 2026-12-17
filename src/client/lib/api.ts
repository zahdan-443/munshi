import type {
  Bootstrap,
  Briefing,
  Chat,
  ChatResponse,
  ChatSummary,
  CreateDraftInput,
  CreateKnowledgeInput,
  CreateLeadInput,
  CreateNoteInput,
  CreateTaskInput,
  DriverDostStatusResponse,
  DriverDostSummary,
  Draft,
  KnowledgeEntry,
  Lead,
  Message,
  Note,
  Task,
} from '../../shared/types';
import { getDriverDostToken } from './driverDost';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = 'error') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  const driverDostToken = await getDriverDostToken().catch(() => null);
  if (driverDostToken) headers['x-driver-dost-token'] = driverDostToken;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers,
    });
  } catch {
    throw new ApiError('Could not reach Munshi. Check your connection.', 0, 'network');
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!response.ok) {
    const message =
      typeof data.message === 'string'
        ? data.message
        : response.status === 401
          ? 'Please sign in again.'
          : 'Something went wrong. Please try again.';
    throw new ApiError(message, response.status, typeof data.error === 'string' ? data.error : 'error');
  }
  return data as T;
}

export const api = {
  session: () =>
    request<{ authenticated: boolean; configured: boolean; aiConfigured: boolean }>('/api/auth/session'),
  login: (passcode: string) =>
    request<{ ok: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  bootstrap: () => request<Bootstrap>('/api/bootstrap'),

  chats: () => request<{ chats: ChatSummary[] }>('/api/chats'),
  chat: (id: string) => request<{ chat: Chat; messages: Message[] }>(`/api/chats/${encodeURIComponent(id)}`),
  deleteChat: (id: string) =>
    request<{ ok: boolean }>(`/api/chats/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sendMessage: (input: { chatId?: string; message: string; language: string }) =>
    request<ChatResponse>('/api/chat', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  tasks: (status?: 'open' | 'done') =>
    request<{ tasks: Task[] }>(`/api/tasks${status ? `?status=${status}` : ''}`),
  createTask: (input: CreateTaskInput) =>
    request<{ task: Task }>('/api/tasks', { method: 'POST', body: JSON.stringify(input) }),
  updateTask: (id: string, patch: Partial<CreateTaskInput> & { status?: Task['status'] }) =>
    request<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  notes: () => request<{ notes: Note[] }>('/api/notes'),
  createNote: (input: CreateNoteInput) =>
    request<{ note: Note }>('/api/notes', { method: 'POST', body: JSON.stringify(input) }),
  deleteNote: (id: string) =>
    request<{ ok: boolean }>(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  leads: () => request<{ leads: Lead[] }>('/api/leads'),
  createLead: (input: CreateLeadInput) =>
    request<{ lead: Lead }>('/api/leads', { method: 'POST', body: JSON.stringify(input) }),
  updateLead: (id: string, patch: Partial<CreateLeadInput>) =>
    request<{ lead: Lead }>(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  drafts: () => request<{ drafts: Draft[] }>('/api/drafts'),
  createDraft: (input: CreateDraftInput) =>
    request<{ draft: Draft }>('/api/drafts', { method: 'POST', body: JSON.stringify(input) }),
  updateDraft: (id: string, patch: Partial<CreateDraftInput>) =>
    request<{ draft: Draft }>(`/api/drafts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  knowledge: (q?: string) =>
    request<{ knowledge: KnowledgeEntry[] }>(
      `/api/knowledge${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  createKnowledge: (input: CreateKnowledgeInput) =>
    request<{ knowledge: KnowledgeEntry }>('/api/knowledge', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteKnowledge: (id: string) =>
    request<{ ok: boolean }>(`/api/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  driverDostStatus: () => request<DriverDostStatusResponse>('/api/driver-dost/status'),
  driverDostSummary: (fresh = false) =>
    request<{ summary: DriverDostSummary }>(`/api/driver-dost/summary${fresh ? '?fresh=1' : ''}`),

  briefing: () => request<{ briefing: Briefing | null }>('/api/briefing'),
  markBriefingRead: (id: string) =>
    request<{ ok: boolean }>(`/api/briefing/${encodeURIComponent(id)}/read`, { method: 'POST' }),
};

export function exportUrl(): string {
  return '/api/export';
}
