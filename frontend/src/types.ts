export interface Lead {
  id: number;
  event_title: string;
  event_organizer: string;
  current_phone: string;
  current_name: string;
  pipeline_stage: PipelineStage;
  last_contact: string | null;
  follow_up_due: string | null;
  notes: string | null;
  location: string | null;
  timeline_str: string | null;
  ig_link: string | null;
  contact_persons: string | null;
  source_filename: string | null;
  metadata_json: string | null;
  deal_info: string | null;
  created_at: string;
  updated_at: string;
}

export type PipelineStage =
  | "LEAD"
  | "FIRST_CONTACT"
  | "CONTACT_HUNT"
  | "NEGOTIATION"
  | "PORTFOLIO_SENT"
  | "MEETING_SETUP"
  | "DEAL"
  | "GHOSTED"
  | "REJECTED"
  | "NEXT_YEAR"
  | "TODO"
  | "FOLLOW_UP";

export const PIPELINE_STAGES: PipelineStage[] = [
  "LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION",
  "PORTFOLIO_SENT", "MEETING_SETUP", "DEAL",
  "GHOSTED", "REJECTED", "NEXT_YEAR",
  "TODO", "FOLLOW_UP",
];

export const STAGE_EMOJI: Record<PipelineStage, string> = {
  LEAD: "🔵", FIRST_CONTACT: "🟡", CONTACT_HUNT: "🟠",
  NEGOTIATION: "🟣", PORTFOLIO_SENT: "🔷",
  MEETING_SETUP: "🟢", DEAL: "✅",
  GHOSTED: "⚫", REJECTED: "🔴", NEXT_YEAR: "⚪",
  TODO: "📌", FOLLOW_UP: "📋",
};

export const ACTIVE_STAGES: Set<PipelineStage> = new Set([
  "LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION",
  "PORTFOLIO_SENT", "MEETING_SETUP",
]);

export interface Chat {
  id: number;
  lead_id: number;
  message: string;
  is_outgoing: boolean;
  is_llm_generated: boolean;
  sent_via_wa: boolean;
  template_id: string | null;
  timestamp: string;
}

export interface Template {
  id: number;
  name: string;
  category: string;
  message: string;
  variables: string;
  llm_context: string | null;
  pdf_path: string | null;
  enabled: boolean;
}

export interface ContactNode {
  id: number;
  lead_id: number;
  parent_id: number | null;
  name: string | null;
  phone: string;
  role: string | null;
  year: number | null;
  is_first_hand: boolean;
  notes: string | null;
}

export interface WaStatus {
  state: "ready" | "initializing" | "disconnected" | "error" | "unknown";
  message?: string;
  whitelistCount?: number;
}

export interface SyncLog {
  synced_at: string;
  posts_imported: number;
  posts_skipped: number;
  posts_no_phone: number;
  posts_total: number;
}

export interface Conversation {
  lead: Lead;
  lastChat: Chat | null;
  unread: number;
}

export interface DailyKanbanLead {
  id: number; title: string; organizer: string;
  fu?: string | null; gmeet?: string | null; last_tag?: string | null;
  tags?: string[];   // lead's active-state tags, latest first (for hover tooltip)
}

export interface ActivityRow {
  id: number;
  lead_id: number;
  action: string;
  tag: string | null;
  detail: string | null;
  user_id: number | null;
  user_name: string | null;
  event_title: string | null;
  event_organizer: string | null;
  event_date: string | null;
  created_at: string;
}
export interface DailyKanbanDay {
  date: string;
  total: number;
  columns: Record<string, DailyKanbanLead[]>;
}
export interface DailyKanbanWeek {
  total: number;
  columns: Record<string, DailyKanbanLead[]>;
}
export interface DailyKanbanResponse {
  columns: string[];
  labels: Record<string, string>;
  days: DailyKanbanDay[];
  week: DailyKanbanWeek;
}

export interface LeadState {
  id: number;
  lead_id: number;
  condition: string;
  tag: string;
  contact_node_id: number | null;
  user_id: number | null;
  fu_datetime: string | null;
  gmeet_datetime: string | null;
  note: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: number;
  username: string;
  display_name: string;
  role: 'manager' | 'sales';
  active: number;
  must_change_pw?: number;
  created_at?: string;
}

export interface SalesReport {
  id: number;
  period_start: string;
  period_end: string;
  report_data: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SalesSummary {
  total_leads: number;
  approached: number;
  not_approached: number;
  ever_gmeet: number;
  follow_up: number;
  gmeet: number;
  next_year: number;
  ghosted: number;
  deal: number;
  rejected: number;
}

export interface RejectionReasonCount {
  reason: string;
  count: number;
}

export interface RejectedLead {
  lead_id: number;
  event_title: string | null;
  event_organizer: string | null;
  current_name: string | null;
  current_phone: string | null;
  reasons: string[];
  notes: string;
  rejected_at: string | null;
}

export interface FunnelBucketLead {
  lead_id: number;
  event_title: string | null;
  event_organizer: string | null;
  current_name: string | null;
  current_phone: string | null;
  at: string | null;
}

export interface WeeklyFunnelPoint {
  period_start: string;
  period_end: string;
  approached: number;
  follow_up: number;
  gmeet: number;
  next_year: number;
  ghosted: number;
  deal: number;
  rejected: number;
}

export interface SalesAnalytics {
  funnel: SalesSummary;
  rejection_reasons: RejectionReasonCount[];
  rejected_leads: RejectedLead[];
  bucket_leads: Record<string, FunnelBucketLead[]>;
  weekly: WeeklyFunnelPoint[];
}

// ── SOP Internal / Client FAQ knowledge base ──
export type SopAudience = 'internal' | 'client';

export interface SopFolder {
  id: number;
  audience: SopAudience;
  name: string;
  slug: string;
  parent_id: number | null;
  order_index: number;
  created_at: string;
}

export interface SopArticleSummary {
  id: number;
  folder_id: number;
  audience: SopAudience;
  title: string;
  slug: string;
  summary: string | null;
  is_published: number;
  order_index: number;
  created_at: string;
  updated_at: string;
}

export interface SopStep {
  id: number;
  article_id: number;
  parent_id: number | null;
  order_index: number;
  title: string;
  description_html: string | null;
  created_at: string;
  updated_at: string;
  children: SopStep[];
}

export interface SopArticle extends SopArticleSummary {
  steps: SopStep[];
}
