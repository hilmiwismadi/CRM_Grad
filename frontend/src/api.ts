import type { Lead, Chat, Template, ContactNode, WaStatus, SyncLog, SalesReport, SalesSummary } from './types';

const BASE = '/api';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
  return res.json();
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`POST ${path}: ${res.status}`);
  return res.json();
}

async function postFile<T>(path: string, file: File): Promise<T> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${BASE}${path}`, { method: 'POST', body: form })
  if (!res.ok) throw new Error(`POST ${path}: ${res.status}`)
  return res.json()
}

export interface LeadsResponse {
  leads: Lead[];
  total: number;
  page: number;
  per_page: number;
}

export const api = {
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

  listSalesReports: () => get<SalesReport[]>('/sales-reports'),

  createSalesReport: (data: { period_start: string; period_end: string; report_data: string; notes?: string }) =>
    post<SalesReport>('/sales-reports', data),

  updateSalesReport: (id: number, data: { period_start?: string; period_end?: string; report_data?: string; notes?: string }) =>
    post<SalesReport>(`/sales-reports/${id}`, data),

  deleteSalesReport: (id: number) =>
    post<{ ok: boolean }>(`/sales-reports/${id}/delete`),
};
