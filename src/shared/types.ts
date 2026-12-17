export type Language = 'en' | 'ur' | 'roman';

export type ViewName = 'chat' | 'desk' | 'growth' | 'knowledge' | 'settings';

export interface Chat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface Message {
  id: string;
  chatId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  meta?: string | null;
}

export interface Task {
  id: string;
  title: string;
  notes: string;
  dueAt: number | null;
  remindAt: number | null;
  status: 'open' | 'done';
  priority: 'low' | 'normal' | 'high';
  category: 'work' | 'personal';
  createdAt: number;
  updatedAt: number;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  tags: string;
  createdAt: number;
  updatedAt: number;
}

export type LeadStatus = 'new' | 'contacted' | 'quoted' | 'booked' | 'delivered' | 'lost';

export interface Lead {
  id: string;
  name: string;
  phone: string;
  origin: string;
  destination: string;
  goods: string;
  tonnage: string;
  status: LeadStatus;
  nextFollowUp: number | null;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface Draft {
  id: string;
  platform: string;
  title: string;
  body: string;
  language: Language;
  status: 'draft' | 'ready' | 'published';
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeEntry {
  id: string;
  title: string;
  content: string;
  tags: string;
  source: string;
  createdAt: number;
  updatedAt: number;
}

export interface Briefing {
  id: string;
  content: string;
  createdAt: number;
  readAt: number | null;
}

export interface ChatSummary extends Chat {
  lastMessage?: string;
}

export interface Bootstrap {
  appName: string;
  authenticated: boolean;
  aiConfigured: boolean;
  counts: {
    tasks: number;
    notes: number;
    leads: number;
    drafts: number;
    knowledge: number;
  };
  latestBriefing: Briefing | null;
  chats: ChatSummary[];
}

export interface ChatResponse {
  chatId: string;
  reply: string;
  toolCalls: string[];
}

export interface ApiError {
  error: string;
  message?: string;
}

export interface CreateTaskInput {
  title: string;
  notes?: string;
  dueAt?: number | null;
  remindAt?: number | null;
  priority?: Task['priority'];
  category?: Task['category'];
}

export interface CreateNoteInput {
  title: string;
  content: string;
  tags?: string;
}

export interface CreateLeadInput {
  name: string;
  phone?: string;
  origin?: string;
  destination?: string;
  goods?: string;
  tonnage?: string;
  status?: LeadStatus;
  nextFollowUp?: number | null;
  notes?: string;
}

export interface CreateDraftInput {
  platform?: string;
  title: string;
  body: string;
  language?: Language;
  status?: Draft['status'];
}

export interface CreateKnowledgeInput {
  title: string;
  content: string;
  tags?: string;
  source?: string;
}

export interface BriefingResponse {
  briefing: Briefing | null;
}
