import type { Lead, Chat, Template, ContactNode, WaStatus, SyncLog, SalesReport, SalesSummary, SalesAnalytics, User, LeadState, DailyKanbanResponse, ActivityRow, SopFolder, SopArticle, SopArticleSummary, SopStep } from './types';

const BASE = '/api';

// ── Auth token (persisted in localStorage) ──────────────────
const TOKEN_KEY = 'crm_token';
export function getToken(): string | null { return localStorage.getItem(TOKEN_KEY); }
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY);
}
// Called on any 401 so the app can bounce back to the login screen.
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) { onUnauthorized = fn; }

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const t = getToken();
  return t ? { ...extra, Authorization: `Bearer ${t}` } : extra;
}

function handle401(status: number) {
  if (status === 401) { setToken(null); onUnauthorized?.(); }
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: authHeaders() });
  if (!res.ok) { handle401(res.status); throw new Error(`GET ${path}: ${res.status}`); }
  return res.json();
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) { handle401(res.status); throw new Error(`POST ${path}: ${res.status}`); }
  return res.json();
}

async function postFile<T>(path: string, file: File): Promise<T> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${BASE}${path}`, { method: 'POST', body: form, headers: authHeaders() })
  if (!res.ok) { handle401(res.status); throw new Error(`POST ${path}: ${res.status}`) }
  return res.json()
}

export interface LeadsResponse {
  leads: Lead[];
  total: number;
  page: number;
  per_page: number;
}

export const api = {
  // ── Auth ──
  login: (username: string, password: string) =>
    post<{ token: string; user: User }>('/auth/login', { username, password }),
  me: () => get<User>('/auth/me'),
  logout: () => post<{ ok: boolean }>('/auth/logout'),
  changePassword: (old_password: string, new_password: string) =>
    post<{ ok: boolean }>('/auth/change-password', { old_password, new_password }),
  listUsers: () => get<User[]>('/users'),
  createUser: (data: { username: string; display_name: string; password: string; role: string }) =>
    post<User>('/users', data),
  updateUser: (id: number, data: Partial<{ display_name: string; role: string; active: boolean; password: string }>) =>
    post<User>(`/users/${id}`, data),

  // ── SOP Tracker: lead states / interactions ──
  listLeadStates: (leadId: number) => get<LeadState[]>(`/leads/${leadId}/states`),
  addLeadState: (leadId: number, data: {
    condition: string; tag: string; contact_node_id?: number | null;
    fu_datetime?: string | null; gmeet_datetime?: string | null; note?: string | null;
    at_date?: string | null;
  }) => post<{ state: LeadState; advanced_stage: string | null }>(`/leads/${leadId}/states`, data),
  updateLeadState: (id: number, data: { fu_datetime?: string; gmeet_datetime?: string; note?: string }) =>
    post<LeadState>(`/states/${id}`, data),
  removeLeadState: (id: number) => post<{ ok: boolean }>(`/states/${id}/remove`),

  getDailyKanban: (start: string, end: string) =>
    get<DailyKanbanResponse>(`/sales-reports/daily?start=${start}&end=${end}`),
  classifyLead: (leadId: number, column: string, atDate?: string, reasons?: string[]) =>
    post<{ ok: boolean }>(`/leads/${leadId}/classify`, { column, at_date: atDate, reasons }),
  addToBoard: (leadId: number, date: string, source: 'database' | 'manual') =>
    post<{ ok: boolean }>(`/leads/${leadId}/add-to-board`, { date, source }),
  removeLeadFromDay: (leadId: number, date: string) =>
    post<{ ok: boolean; removed: number }>(`/leads/${leadId}/remove-from-day`, { date }),

  getActivity: (params?: { date?: string; lead_id?: number; user_id?: number }) => {
    const q = new URLSearchParams()
    if (params?.date) q.set('date', params.date)
    if (params?.lead_id) q.set('lead_id', String(params.lead_id))
    if (params?.user_id) q.set('user_id', String(params.user_id))
    const s = q.toString()
    return get<ActivityRow[]>(`/activity${s ? `?${s}` : ''}`)
  },

  listLeads: (tab?: string, search?: string, page?: number, perPage?: number) =>
    get<LeadsResponse>(`/leads?tab=${tab || 'all'}&search=${encodeURIComponent(search || '')}&page=${page || 1}&per_page=${perPage || 25}`),

  getLead: (id: number) => get<Lead>(`/leads/${id}`),

  getLeadsByIds: (ids: number[]) => post<Lead[]>('/leads/by-ids', ids),

  getLeadsTooltipData: (ids: number[]) => post<Partial<Lead>[]>('/leads/tooltip-data', ids),

  searchLeadByName: (name: string) => get<Partial<Lead>>(`/leads/search-by-name/${encodeURIComponent(name)}`),

  updateLead: (id: number, data: Partial<Lead>) =>
    post<Lead>(`/leads/${id}`, data),

  listChats: (leadId: number, contactPhone?: string) =>
    get<Chat[]>(`/leads/${leadId}/chats?contact_phone=${encodeURIComponent(contactPhone || '')}`),

  listContactNodes: (leadId: number) =>
    get<ContactNode[]>(`/leads/${leadId}/contacts`),

  addContactNode: (leadId: number, data: Partial<ContactNode>) =>
    post<ContactNode>(`/leads/${leadId}/contacts`, data),

  listTemplates: () => get<Template[]>('/templates'),

  sendMessage: (leadId: number, message: string, isLlm: boolean, templateId?: string, pdfUrl?: string) =>
    post<Chat>(`/leads/${leadId}/send`, { message, is_llm_generated: isLlm, template_id: templateId, pdf_url: pdfUrl }),

  saveDraft: (leadId: number, message: string, isLlm: boolean, templateId?: string) =>
    post<Chat>(`/leads/${leadId}/draft`, { message, is_llm_generated: isLlm, template_id: templateId }),

  createLead: (data: Partial<Lead>) =>
    post<Lead>('/leads/create', data),

  generateReply: (templateId: number, leadId: number, chatHistory: Chat[]) =>
    post<{ reply: string }>('/llm/generate', { template_id: templateId, lead_id: leadId, chat_history: chatHistory }),

  syncFromScraper: () => post<SyncLog>('/sync'),

  getSyncStatus: () => get<SyncLog | null>('/sync/status'),

  getWaStatus: () => get<WaStatus>('/wa/status'),

  pollIncoming: (since: number) =>
    get<{ messages: { lead_id: number; chat: Chat }[]; lastId: number }>(`/wa/poll?since=${since}`),

  createTemplate: (data: { name: string; category: string; message?: string; llm_context?: string }) =>
    post<Template>('/templates', data),

  updateTemplate: (id: number, data: Partial<Template>) =>
    post<Template>(`/templates/${id}`, data),

  uploadTemplatePdf: (id: number, file: File) =>
    postFile<Template>(`/templates/${id}/upload-pdf`, file),

  removeTemplatePdf: (id: number) =>
    post<Template>(`/templates/${id}/remove-pdf`),

  getLogs: () => get<{
    services: { name: string; port: number; status: string; detail: string }[]
    last_sync: SyncLog | null
    events: { source: string; message: string; timestamp: string }[]
  }>('/logs'),

  getSalesSummary: () => get<SalesSummary>('/sales-reports/summary'),

  getSalesAnalytics: () => get<SalesAnalytics>('/sales-reports/analytics'),

  updateRejectReasons: (leadId: number, reasons: string[]) =>
    post<{ ok: boolean }>(`/leads/${leadId}/reject-reason`, { reasons }),

  updateRejectNotes: (leadId: number, notes: string) =>
    post<{ ok: boolean }>(`/leads/${leadId}/reject-notes`, { notes }),

  getRejectionReasons: () => get<{ reasons: string[] }>('/settings/rejection-reasons'),
  updateRejectionReasons: (reasons: string[], renames?: Record<string, string>) =>
    post<{ reasons: string[] }>('/settings/rejection-reasons', { reasons, renames }),

  listSalesReports: () => get<SalesReport[]>('/sales-reports'),

  createSalesReport: (data: { period_start: string; period_end: string; report_data: string; notes?: string }) =>
    post<SalesReport>('/sales-reports', data),

  updateSalesReport: (id: number, data: { period_start?: string; period_end?: string; report_data?: string; notes?: string }) =>
    post<SalesReport>(`/sales-reports/${id}`, data),

  deleteSalesReport: (id: number) =>
    post<{ ok: boolean }>(`/sales-reports/${id}/delete`),

  // ── SOP admin (auth required) — manages BOTH the internal SOP and the
  // client-facing FAQ content; audience selects which knowledge base ──
  sop: {
    listFolders: (audience: 'internal' | 'client' = 'internal') =>
      get<SopFolder[]>(`/sop/folders?audience=${audience}`),
    getFolderBySlug: (slug: string) => get<SopFolder>(`/sop/folders/by-slug/${encodeURIComponent(slug)}`),
    createFolder: (name: string, audience: 'internal' | 'client' = 'internal', parentId?: number | null) =>
      post<SopFolder>('/sop/folders', { name, audience, parent_id: parentId ?? null }),
    updateFolder: (id: number, data: Partial<{ name: string; parent_id: number | null; order_index: number }>) =>
      post<SopFolder>(`/sop/folders/${id}`, data),
    deleteFolder: (id: number) => post<{ ok: boolean }>(`/sop/folders/${id}/delete`),

    listArticles: (folderId?: number) =>
      get<SopArticleSummary[]>(`/sop/articles${folderId ? `?folder_id=${folderId}` : ''}`),
    getArticle: (id: number) => get<SopArticle>(`/sop/articles/${id}`),
    createArticle: (data: { folder_id: number; title: string; summary?: string }) =>
      post<SopArticle>('/sop/articles', data),
    updateArticle: (id: number, data: Partial<{ title: string; summary: string; folder_id: number; is_published: boolean; order_index: number; slug: string }>) =>
      post<SopArticle>(`/sop/articles/${id}`, data),
    deleteArticle: (id: number) => post<{ ok: boolean }>(`/sop/articles/${id}/delete`),

    createStep: (articleId: number, data: { parent_id?: number | null; title: string; description_html?: string }) =>
      post<SopStep>(`/sop/articles/${articleId}/steps`, data),
    updateStep: (id: number, data: Partial<{ title: string; description_html: string; order_index: number }>) =>
      post<SopStep>(`/sop/steps/${id}`, data),
    deleteStep: (id: number) => post<{ ok: boolean }>(`/sop/steps/${id}/delete`),
    outdentStep: (id: number) => post<SopStep>(`/sop/steps/${id}/outdent`),
    indentStep: (id: number) => post<SopStep>(`/sop/steps/${id}/indent`),

    uploadMedia: (file: File) => postFile<{ url: string }>('/sop/upload', file),
  },

  // ── Client FAQ (public, no auth) ──
  faq: {
    listFolders: () => get<SopFolder[]>('/faq/folders'),
    listArticles: (folderId: number) => get<SopArticleSummary[]>(`/faq/articles?folder_id=${folderId}`),
    getArticle: (slug: string) => get<SopArticle>(`/faq/articles/${encodeURIComponent(slug)}`),
  },
};
