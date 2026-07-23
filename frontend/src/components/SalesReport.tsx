import { useState, useEffect } from 'react'
import { api } from '../api'
import type { SalesReport, SalesSummary, Lead } from '../types'
import DailyKanban from './DailyKanban'

// Structured deal info sections (flexible bullet list per section)
const DEAL_SECTIONS = [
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

type DealInfoText = Record<string, string>

// Parse stored deal_info JSON into per-section textarea text (bullets = lines)
function parseDealInfo(raw: string | null | undefined): DealInfoText {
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

// Serialize per-section text back into { key: string[] } JSON
function serializeDealInfo(text: DealInfoText): string {
  const obj: Record<string, string[]> = {}
  for (const s of DEAL_SECTIONS) {
    obj[s.key] = (text[s.key] || '')
      .split('\n')
      .map(l => l.replace(/\s+$/, ''))
      .filter(l => l.trim() !== '')
  }
  return JSON.stringify(obj)
}

function dealInfoHasContent(raw: string | null | undefined): boolean {
  const parsed = parseDealInfo(raw)
  return Object.values(parsed).some(v => v.trim() !== '')
}

const CATEGORIES = [
  { key: 'follow_up', label: 'Follow Up', color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30', icon: '📋' },
  { key: 'gmeet', label: 'Gmeet', color: 'bg-green-500/20 text-green-300 border-green-500/30', icon: '🟢' },
  { key: 'next_year', label: 'Next Year', color: 'bg-gray-500/20 text-gray-300 border-gray-500/30', icon: '⚪' },
  { key: 'ghosted', label: 'Ghosted', color: 'bg-red-500/20 text-red-300 border-red-500/30', icon: '⚫' },
  { key: 'deal', label: 'Deal', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', icon: '✅' },
]

const STAGE_MAP: Record<string, string> = {
  follow_up: 'FOLLOW_UP',
  gmeet: 'MEETING_SETUP',
  next_year: 'NEXT_YEAR',
  ghosted: 'GHOSTED',
  deal: 'DEAL',
}

type ReportDataItem = number | string

function parseReportData(data: string): Record<string, ReportDataItem[]> {
  try {
    const parsed = JSON.parse(data)
    const result: Record<string, ReportDataItem[]> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value)) {
        // Keep both strings and numbers
        result[key] = value.filter(v => v !== null && v !== undefined && v !== '')
      } else {
        result[key] = []
      }
    }
    return result
  } catch {
    return { follow_up: [], gmeet: [], next_year: [], ghosted: [], deal: [] }
  }
}

// Tooltip: hover shows a quick preview, click opens the Deal Info editor
function LeadTooltip({
  identifier,
  lead,
  onHover,
  onOpen,
  children
}: {
  identifier: number | string
  lead: Partial<Lead> | null
  onHover: (identifier: number | string) => void
  onOpen: (identifier: number | string) => void
  children: React.ReactNode
}) {
  const [hovered, setHovered] = useState(false)

  const handleMouseEnter = () => {
    setHovered(true)
    onHover(identifier)
  }

  const handleMouseLeave = () => {
    setHovered(false)
  }

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    onOpen(identifier)
  }

  return (
    <div className="relative inline-block"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={handleClick}>
      {children}
      {hovered && lead && (
        <div
          className="absolute left-0 top-full mt-1 z-50 bg-[#2a3942] border border-[#3e4a52] rounded-lg p-3 shadow-xl min-w-[280px] text-xs">
          <div className="space-y-1.5">
            <div className="font-bold text-[#e9edef] border-b border-[#3e4a52] pb-1.5 mb-1.5 flex items-center justify-between">
              <span>{lead.event_title || 'Untitled Event'}</span>
            </div>
            <div className="grid grid-cols-[80px_1fr] gap-x-2 gap-y-1">
              <span className="text-[#8696a0]">Organizer:</span>
              <span className="text-[#d1d7db]">{lead.event_organizer || '—'}</span>

              <span className="text-[#8696a0]">Phone:</span>
              <span className="text-[#d1d7db] select-all">{lead.current_phone || '—'}</span>

              <span className="text-[#8696a0]">Contact:</span>
              <span className="text-[#d1d7db]">{lead.current_name || '—'}</span>

              <span className="text-[#8696a0]">Location:</span>
              <span className="text-[#d1d7db]">{lead.location || '—'}</span>

              <span className="text-[#8696a0]">Timeline:</span>
              <span className="text-[#d1d7db]">{lead.timeline_str || '—'}</span>

              <span className="text-[#8696a0]">Stage:</span>
              <span className="text-[#d1d7db]">{lead.pipeline_stage?.replace('_', ' ') || '—'}</span>

              <span className="text-[#8696a0]">Instagram:</span>
              {lead.ig_link ? (
                <a href={lead.ig_link} target="_blank" rel="noreferrer"
                  onClick={e => e.stopPropagation()}
                  className="text-[#53bdeb] hover:underline break-all">{lead.ig_link}</a>
              ) : (
                <span className="text-[#d1d7db]">—</span>
              )}

              {lead.notes && (
                <>
                  <span className="text-[#8696a0]">Notes:</span>
                  <span className="text-[#d1d7db] col-span-1 break-words select-all">{lead.notes}</span>
                </>
              )}
            </div>
            <div className="text-[10px] text-[#667781] mt-2 pt-2 border-t border-[#3e4a52] italic text-center">
              📝 Click to edit deal info
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Deal Info editor modal — 10 structured sections, each a flexible bullet list
function DealInfoModal({
  lead,
  onClose,
  onSaved,
}: {
  lead: Lead
  onClose: () => void
  onSaved: (updated: Lead) => void
}) {
  const [text, setText] = useState<DealInfoText>(() => parseDealInfo(lead.deal_info))
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    setSaving(true)
    try {
      const updated = await api.updateLead(lead.id, { deal_info: serializeDealInfo(text) })
      onSaved(updated)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const title = lead.event_title || lead.event_organizer || `Lead #${lead.id}`

  const infoRows: { label: string; value: string | null; ig?: boolean }[] = [
    { label: 'Organizer', value: lead.event_organizer },
    { label: 'Phone', value: lead.current_phone },
    { label: 'Contact', value: lead.current_name },
    { label: 'Location', value: lead.location },
    { label: 'Timeline', value: lead.timeline_str },
    { label: 'Stage', value: lead.pipeline_stage?.replace('_', ' ') || null },
    { label: 'Instagram', value: lead.ig_link, ig: true },
  ]

  return (
    <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-[#1f2c33] rounded-xl w-[1080px] max-w-[96vw] max-h-[90vh] overflow-hidden border border-[#222d34] flex flex-col"
        onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#222d34]">
          <div>
            <h2 className="text-lg font-bold text-[#e9edef]">📝 Deal Info</h2>
            <p className="text-sm text-[#00a884] font-semibold">{title}</p>
          </div>
          <span className="text-xs text-[#8696a0]">Lead #{lead.id}</span>
        </div>

        {/* Body: left info panel + right editor */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left: main lead info */}
          <div className="w-[280px] shrink-0 bg-[#161f25] border-r border-[#222d34] p-5 overflow-y-auto">
            <div className="text-[11px] uppercase tracking-wide text-[#8696a0] font-semibold mb-3">Lead Info</div>
            <div className="space-y-3 text-sm">
              {infoRows.map(row => (
                <div key={row.label}>
                  <div className="text-[11px] text-[#8696a0]">{row.label}</div>
                  {row.ig ? (
                    row.value ? (
                      <a href={row.value} target="_blank" rel="noreferrer"
                        className="text-[#53bdeb] hover:underline break-all">{row.value}</a>
                    ) : <span className="text-[#667781]">—</span>
                  ) : (
                    <div className="text-[#e9edef] break-words">{row.value || <span className="text-[#667781]">—</span>}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Right: deal info sections */}
          <div className="flex-1 overflow-y-auto p-6">
            <div className="grid grid-cols-2 gap-4">
              {DEAL_SECTIONS.map(s => (
                <div key={s.key} className={s.key === 'bottleneck' ? 'col-span-2' : ''}>
                  <label className="text-xs text-[#8696a0] font-semibold block mb-1">{s.label}</label>
                  <textarea
                    value={text[s.key] || ''}
                    onChange={e => setText(prev => ({ ...prev, [s.key]: e.target.value }))}
                    placeholder={s.placeholder}
                    rows={3}
                    className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm resize-y placeholder:text-[#4a5a63]" />
                </div>
              ))}
            </div>
            <div className="text-[10px] text-[#667781] mt-2">
              💡 One bullet per line. Indent with spaces for sub-points.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-2 justify-end px-6 py-4 border-t border-[#222d34]">
          <button onClick={onClose}
            className="px-4 py-2 text-sm text-[#8696a0] hover:text-[#e9edef]">Cancel</button>
          <button onClick={handleSave} disabled={saving}
            className="px-4 py-2 bg-[#00a884] text-white rounded-lg text-sm font-semibold hover:bg-[#06cf9c] disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

// Lead data cache for tooltips (shared across all reports)
const leadTooltipCache = new Map<number | string, Partial<Lead>>()
const pendingFetches = new Map<number | string, Promise<void>>()

export default function SalesReportPage() {
  const [reports, setReports] = useState<SalesReport[]>([])
  const [summary, setSummary] = useState<SalesSummary | null>(null)
  const [leadsMap, setLeadsMap] = useState<Record<number, Partial<Lead>>>({})
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [reportData, setReportData] = useState('')
  const [notes, setNotes] = useState('')
  const [dealLead, setDealLead] = useState<Lead | null>(null)
  const [dealLoading, setDealLoading] = useState(false)
  // Leads that already have saved deal info (id set) — drives the 📝 marker
  const [dealInfoIds, setDealInfoIds] = useState<Set<number>>(new Set())

  useEffect(() => {
    loadData()
  }, [])

  // Open the Deal Info editor for a report item (resolve name/id → full lead)
  async function openDealInfo(identifier: number | string) {
    if (dealLoading) return
    setDealLoading(true)
    try {
      let id: number | null = typeof identifier === 'number' ? identifier : null
      if (id === null) {
        const cached = leadTooltipCache.get(identifier)
        const resolved = cached || (await fetchLeadTooltip(identifier))
        id = resolved?.id ?? null
      }
      if (!id) {
        alert(`No lead found for "${identifier}". Create it as a lead first, or use its lead ID.`)
        return
      }
      const full = await api.getLead(id)
      setDealLead(full)
    } catch (err) {
      alert('Failed to load lead deal info.')
      console.error(err)
    } finally {
      setDealLoading(false)
    }
  }

  function handleDealSaved(updated: Lead) {
    setDealInfoIds(prev => {
      const next = new Set(prev)
      if (dealInfoHasContent(updated.deal_info)) next.add(updated.id)
      else next.delete(updated.id)
      return next
    })
  }

  async function loadData() {
    const [reportsData, summaryData] = await Promise.all([
      api.listSalesReports(),
      api.getSalesSummary()
    ])
    setReports(reportsData)
    setSummary(summaryData)

    // Preload 📝 markers: fetch numeric-id leads referenced in reports, flag those with deal info
    const ids = new Set<number>()
    for (const r of reportsData) {
      const data = parseReportData(r.report_data)
      for (const arr of Object.values(data)) {
        for (const item of arr) {
          if (typeof item === 'number') ids.add(item)
        }
      }
    }
    if (ids.size > 0) {
      try {
        const leads = await api.getLeadsByIds([...ids])
        const flagged = new Set<number>()
        for (const l of leads) {
          if (dealInfoHasContent(l.deal_info)) flagged.add(l.id)
        }
        setDealInfoIds(prev => new Set([...prev, ...flagged]))
      } catch (err) {
        console.error('Failed to preload deal info markers', err)
      }
    }
  }

  // Lazy load lead tooltip data on hover (supports both IDs and names)
  async function fetchLeadTooltip(identifier: number | string) {
    // Check cache first
    if (leadTooltipCache.has(identifier)) {
      return leadTooltipCache.get(identifier)!
    }

    // Check if already fetching
    if (pendingFetches.has(identifier)) {
      await pendingFetches.get(identifier)
      return leadTooltipCache.get(identifier)!
    }

    // Fetch from API
    const fetchPromise = (async () => {
      try {
        let lead: Partial<Lead> | null = null

        if (typeof identifier === 'number') {
          // Fetch by ID
          const leads = await api.getLeadsTooltipData([identifier])
          lead = leads.length > 0 ? leads[0] : null
        } else {
          // Search by name
          try {
            lead = await api.searchLeadByName(identifier)
          } catch (err) {
            // Lead not found by name
            console.log(`Lead not found: ${identifier}`)
          }
        }

        if (lead) {
          leadTooltipCache.set(identifier, lead)
          const key = typeof identifier === 'number' ? identifier : lead.id || identifier
          setLeadsMap(prev => ({ ...prev, [key]: lead }))
        }
      } finally {
        pendingFetches.delete(identifier)
      }
    })()

    pendingFetches.set(identifier, fetchPromise)
    await fetchPromise
    return leadTooltipCache.get(identifier)
  }

  function openNewForm() {
    setEditId(null); setPeriodStart(''); setPeriodEnd('')
    // Default to string format (easier for manual entry)
    setReportData(JSON.stringify({
      follow_up: [],
      gmeet: [],
      next_year: [],
      ghosted: [],
      deal: []
    }, null, 2))
    setNotes(''); setShowForm(true)
  }

  function openEdit(r: SalesReport) {
    setEditId(r.id); setPeriodStart(r.period_start); setPeriodEnd(r.period_end)
    setReportData(r.report_data); setNotes(r.notes || ''); setShowForm(true)
  }

  async function handleSave() {
    if (!periodStart || !periodEnd) return
    const data = { period_start: periodStart, period_end: periodEnd, report_data: reportData, notes }
    if (editId) {
      await api.updateSalesReport(editId, data)
    } else {
      await api.createSalesReport(data)
    }
    setShowForm(false); loadData()
  }

  async function handleDelete(id: number) {
    await api.deleteSalesReport(id)
    loadData()
  }

  const stageSummary = summary?.by_stage || {}

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#0b141a]">
      <div className="flex items-center justify-between px-6 py-4 border-b border-[#222d34]">
        <h1 className="text-xl font-bold text-[#e9edef]">📊 Sales Progress Report</h1>
        <button onClick={openNewForm}
          className="px-4 py-2 bg-[#00a884] text-white rounded-lg text-sm font-semibold hover:bg-[#06cf9c] transition-colors">
          + New Report
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-6 gap-3">
          <div className="bg-[#1f2c33] rounded-xl p-4 border border-[#222d34]">
            <div className="text-xs text-[#8696a0] uppercase tracking-wide">Total Leads</div>
            <div className="text-2xl font-bold text-[#e9edef] mt-1">{summary?.total_leads || 0}</div>
          </div>
          {CATEGORIES.map(cat => {
            const stage = STAGE_MAP[cat.key]
            const count = stageSummary[stage] || 0
            return (
              <div key={cat.key} className={`rounded-xl p-4 border ${cat.color}`}>
                <div className="text-xs uppercase tracking-wide opacity-80">{cat.icon} {cat.label}</div>
                <div className="text-2xl font-bold mt-1">{count}</div>
              </div>
            )
          })}
        </div>

        {/* Form Modal */}
        {showForm && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center" onClick={() => setShowForm(false)}>
            <div className="bg-[#1f2c33] rounded-xl p-6 w-[640px] max-h-[80vh] overflow-y-auto border border-[#222d34]" onClick={e => e.stopPropagation()}>
              <h2 className="text-lg font-bold text-[#e9edef] mb-4">{editId ? 'Edit Report' : 'New Report'}</h2>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="text-xs text-[#8696a0] block mb-1">Period Start</label>
                  <input type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)}
                    className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm" />
                </div>
                <div>
                  <label className="text-xs text-[#8696a0] block mb-1">Period End</label>
                  <input type="date" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)}
                    className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm" />
                </div>
              </div>
              <div className="mb-4">
                <label className="text-xs text-[#8696a0] block mb-1">
                  Report Data (JSON) - Use lead names (strings) or lead IDs (numbers)
                </label>
                <textarea value={reportData} onChange={e => setReportData(e.target.value)}
                  className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm font-mono h-48 resize-y"
                  placeholder='{"follow_up":["Kansas 3.0"],"gmeet":["SKIPICUP"],"next_year":[],"ghosted":["Sternum","IDEANATION"],"deal":[]}' />
                <div className="text-[10px] text-[#667781] mt-1">
                  💡 Tip: Use lead names as strings ["Name1", "Name2"] or lead IDs as numbers [123, 456] for tooltips
                </div>
              </div>
              <div className="mb-4">
                <label className="text-xs text-[#8696a0] block mb-1">Notes</label>
                <input type="text" value={notes} onChange={e => setNotes(e.target.value)}
                  className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm" />
              </div>
              <div className="flex gap-2 justify-end">
                <button onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-sm text-[#8696a0] hover:text-[#e9edef]">Cancel</button>
                <button onClick={handleSave}
                  className="px-4 py-2 bg-[#00a884] text-white rounded-lg text-sm font-semibold hover:bg-[#06cf9c]">
                  {editId ? 'Update' : 'Create'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Period Report Cards */}
        {reports.map(report => {
          const data = parseReportData(report.report_data)

          // Calculate per-period summary
          const periodSummary = {
            total: Object.values(data).flat().length,
            follow_up: data.follow_up?.length || 0,
            gmeet: data.gmeet?.length || 0,
            next_year: data.next_year?.length || 0,
            ghosted: data.ghosted?.length || 0,
            deal: data.deal?.length || 0,
          }

          return (
            <div key={report.id} className="bg-[#1f2c33] rounded-xl border border-[#222d34] overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3 bg-[#2a3942] border-b border-[#222d34]">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold text-[#e9edef]">
                    📅 {report.period_start} — {report.period_end}
                  </span>
                  {report.notes && (
                    <span className="text-xs text-[#8696a0]">— {report.notes}</span>
                  )}
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openEdit(report)}
                    className="px-3 py-1 text-xs text-[#8696a0] hover:text-[#e9edef] border border-[#222d34] rounded">Edit</button>
                  <button onClick={() => handleDelete(report.id)}
                    className="px-3 py-1 text-xs text-red-400 hover:text-red-300 border border-[#222d34] rounded">Delete</button>
                </div>
              </div>

              {/* Per-Period Kanban Summary */}
              <div className="px-5 pt-4 pb-3 border-b border-[#222d34]">
                <div className="grid grid-cols-6 gap-2">
                  <div className="bg-[#2a3942] rounded-lg p-2 border border-[#3e4a52]">
                    <div className="text-[10px] text-[#8696a0] uppercase tracking-wide">Total Leads</div>
                    <div className="text-lg font-bold text-[#e9edef] mt-0.5">{periodSummary.total}</div>
                  </div>
                  {CATEGORIES.map(cat => {
                    const count = periodSummary[cat.key as keyof typeof periodSummary]
                    return (
                      <div key={cat.key} className={`rounded-lg p-2 border ${cat.color}`}>
                        <div className="text-[10px] uppercase tracking-wide opacity-80">{cat.icon} {cat.label}</div>
                        <div className="text-lg font-bold mt-0.5">{count}</div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Daily Activity — nested per-day kanban derived from the activity log */}
              <div className="px-5 pt-4 pb-3 border-b border-[#222d34]">
                <div className="text-xs font-semibold text-[#8696a0] uppercase tracking-wide mb-2">🗓️ Daily Activity</div>
                <DailyKanban start={report.period_start} end={report.period_end} />
              </div>

              <div className="p-5">
                <div className="text-xs font-semibold text-[#8696a0] uppercase tracking-wide mb-3">📇 Manual Lists (legacy)</div>
                <div className="grid grid-cols-5 gap-4">
                  {CATEGORIES.map(cat => {
                    const items = data[cat.key] || []
                    return (
                      <div key={cat.key}>
                        <div className={`text-xs font-semibold tracking-wide mb-3 px-3 py-1 rounded-full inline-block border ${cat.color}`}>
                          {cat.icon} {cat.label} ({items.length})
                        </div>
                        {items.length === 0 && (
                          <div className="text-xs text-[#667781] italic px-1">—</div>
                        )}
                        <ol className="list-none space-y-0.5">
                          {items.map((item: ReportDataItem, i: number) => {
                            // Handle both old format (strings) and new format (lead IDs)
                            const isNumber = typeof item === 'number'

                            // For numbers, use the ID; for strings, check cache or use null
                            let lead: Partial<Lead> | null = null
                            if (isNumber) {
                              lead = leadsMap[item] || null
                            } else {
                              // Check if we've cached this string name
                              const cached = leadTooltipCache.get(item)
                              if (cached) {
                                lead = leadsMap[cached.id!] || cached
                              }
                            }

                            const displayName = isNumber
                              ? (lead?.event_organizer || lead?.event_title || `Lead #${item}`)
                              : String(item)

                            const leadId = isNumber ? item : lead?.id
                            const hasDeal = leadId != null && dealInfoIds.has(leadId)

                            return (
                              <li key={i} className="text-xs text-[#d1d7db] px-1 py-0.5 hover:bg-[#2a3942] rounded cursor-pointer flex gap-2">
                                <span className="text-[#667781] shrink-0">{i + 1}.</span>
                                <LeadTooltip
                                  identifier={item}
                                  lead={lead}
                                  onHover={fetchLeadTooltip}
                                  onOpen={openDealInfo}>
                                  <span className="hover:text-[#00a884] transition-colors">
                                    {displayName}
                                    {hasDeal && <span className="ml-1" title="Has deal info">📝</span>}
                                  </span>
                                </LeadTooltip>
                              </li>
                            )
                          })}
                        </ol>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )
        })}

        {reports.length === 0 && !showForm && (
          <div className="text-center text-[#667781] py-20">
            <div className="text-4xl mb-3">📊</div>
            <p>Belum ada laporan sales. Klik "+ New Report" untuk mulai.</p>
          </div>
        )}
      </div>

      {dealLead && (
        <DealInfoModal
          lead={dealLead}
          onClose={() => setDealLead(null)}
          onSaved={handleDealSaved}
        />
      )}
    </div>
  )
}
