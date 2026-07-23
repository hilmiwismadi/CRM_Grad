// Shared Deal Info config + helpers. Both the sales-report "manual list" modal and
// the new Kanban card modal edit the SAME field (leads.deal_info) via this module —
// one source of truth, no duplication.
export const DEAL_SECTIONS = [
  { key: 'event_name', label: 'Event Name', placeholder: 'Skipi' },
  { key: 'instagram', label: 'Instagram', placeholder: 'https://www.instagram.com/...' },
  { key: 'eo', label: 'EO', placeholder: 'SMA IPEKA Puri' },
  { key: 'event_lomba', label: 'Event Lomba', placeholder: 'Debat\nBCC\nKonser Hindia' },
  { key: 'timeline', label: 'Timeline', placeholder: '20 Juli: Pembukaan pendaftaran\n23 Oktober: D-Day' },
  { key: 'price_range', label: 'Price Range', placeholder: 'Pendaftaran: Rp200.000–Rp250.000' },
  { key: 'quantity_estimated', label: 'Quantity Estimated', placeholder: 'Lomba: ±100 pendaftar' },
  { key: 'fee_proposed', label: 'Fee Proposed', placeholder: 'Lomba: Rp22.500 × 100 = Rp2.250.000' },
  { key: 'sponsor_proposed', label: 'Sponsor Proposed', placeholder: 'Rp1.500.000' },
  { key: 'bottleneck', label: 'Bottleneck', placeholder: 'DP 50% saat MoU' },
] as const

export type DealInfoText = Record<string, string>

export function parseDealInfo(raw: string | null | undefined): DealInfoText {
  let obj: Record<string, unknown> = {}
  try { obj = raw ? JSON.parse(raw) : {} } catch { obj = {} }
  const res: DealInfoText = {}
  for (const s of DEAL_SECTIONS) {
    const v = obj[s.key]
    if (Array.isArray(v)) res[s.key] = v.join('\n')
    else if (typeof v === 'string') res[s.key] = v
    else res[s.key] = ''
  }
  return res
}

export function serializeDealInfo(text: DealInfoText): string {
  const obj: Record<string, string[]> = {}
  for (const s of DEAL_SECTIONS) {
    obj[s.key] = (text[s.key] || '')
      .split('\n')
      .map(l => l.replace(/\s+$/, ''))
      .filter(l => l.trim() !== '')
  }
  return JSON.stringify(obj)
}

export function dealInfoHasContent(raw: string | null | undefined): boolean {
  const parsed = parseDealInfo(raw)
  return Object.values(parsed).some(v => v.trim() !== '')
}
