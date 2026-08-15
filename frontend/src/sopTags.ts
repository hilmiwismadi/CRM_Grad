// Mirror of backend constants.py SOP taxonomy — keep codes in sync.
export type SopCondition = 'new_lead' | 'reply_standard' | 'reply_prev_year'
export type SopAction = null | 'set_fu' | 'set_gmeet' | 'add_contact'

export interface SopTagDef {
  code: string
  condition: SopCondition
  label: string
  action: SopAction
}

export const SOP_CONDITIONS: { code: SopCondition; label: string; icon: string }[] = [
  { code: 'new_lead', label: 'New Lead', icon: '🆕' },
  { code: 'reply_standard', label: 'Reply — Standard', icon: '💬' },
  { code: 'reply_prev_year', label: 'Reply — Prev-Year EO', icon: '📇' },
]

export const SOP_TAGS: SopTagDef[] = [
  { code: 'no_reply',           condition: 'new_lead',        label: 'No Reply',               action: null },
  { code: 'send_pdf_link',      condition: 'reply_standard',  label: 'Send PDF Link',          action: null },
  { code: 'receive_client_pdf', condition: 'reply_standard',  label: 'Receive Client PDF',     action: null },
  { code: 'fu_needed',          condition: 'reply_standard',  label: 'FU Needed',              action: 'set_fu' },
  { code: 'gmeet_proposed',     condition: 'reply_standard',  label: 'GMeet Proposed',         action: null },
  { code: 'gmeet_align',        condition: 'reply_standard',  label: 'GMeet Align',            action: 'set_gmeet' },
  { code: 'first_hand_given',   condition: 'reply_prev_year', label: '1st Hand Given',         action: 'add_contact' },
  { code: 'wait_client',        condition: 'reply_prev_year', label: 'Wait Client to Contact', action: 'set_fu' },
  { code: 'event_not_prepared', condition: 'reply_prev_year', label: 'Event Not Prepared',     action: 'set_fu' },
]

export const TAG_LABEL: Record<string, string> =
  Object.fromEntries(SOP_TAGS.map(t => [t.code, t.label]))

export const TAG_DEF: Record<string, SopTagDef> =
  Object.fromEntries(SOP_TAGS.map(t => [t.code, t]))

