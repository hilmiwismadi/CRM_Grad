import { useState, useMemo } from 'react'
import type { Lead } from '../types'
import { STAGE_EMOJI, PIPELINE_STAGES } from '../types'
import { toWIB } from '../lib/time'

interface Props {
  leads: Lead[]
  loading: boolean
  search: string
  onSearchChange: (s: string) => void
  stageFilter: string
  onStageFilterChange: (s: string) => void
  dateFrom: string
  dateTo: string
  onDateFromChange: (s: string) => void
  onDateToChange: (s: string) => void
  onStatusChange: (id: number, stage: string) => void
  onSelectLead: (lead: Lead) => void
  onUpdateLead: (id: number, data: Partial<Lead>) => void
}

const QUICK_STATUS = ['TODO', 'FOLLOW_UP', 'NEXT_YEAR', 'GHOSTED'] as const

const MONTHS = [
  '', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
]

interface LeadMeta {
  expected_month?: number
  expected_year?: number
}

function parseMeta(lead: Lead): LeadMeta {
  try {
    if (!lead.metadata_json || lead.metadata_json === '{}') return {}
    return JSON.parse(lead.metadata_json)
  } catch { return {} }
}

function formatPostedDate(ts: string | null | undefined): string {
  const d = toWIB(ts)
  if (!d) return '—'
  const now = toWIB(new Date().toISOString())!
  if (d.toDateString() === now.toDateString()) return `Today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })
}

function stageClass(stage: string): string {
  if (stage === 'DEAL') return 'text-green-400 bg-green-900/30'
  if (stage === 'GHOSTED') return 'text-gray-400 bg-gray-700/30'
  if (stage === 'REJECTED' || stage === 'NEXT_YEAR') return 'text-red-400 bg-red-900/30'
  if (stage === 'TODO' || stage === 'FOLLOW_UP') return 'text-blue-400 bg-blue-900/20'
  if (stage === 'LEAD' || stage === 'FIRST_CONTACT') return 'text-amber-400 bg-amber-900/20'
  return 'text-purple-400 bg-purple-900/20'
}

const SHORT_STAGE: Record<string, string> = {
  FIRST_CONTACT: '1st Contact', CONTACT_HUNT: 'C.Hunt', FOLLOW_UP: 'Follow Up',
  PORTFOLIO_SENT: 'Portfolio', MEETING_SETUP: 'Meeting', NEXT_YEAR: 'Nx Year',
}
const stageLabel = (s: string) => SHORT_STAGE[s] || s.replace(/_/g, ' ').toLowerCase()

// Status + Expected-month pickers are shared by the desktop table and the
// mobile card list, so both views stay in sync with one implementation.
function StatusPicker({ lead, open, onToggle, onClose, onStatusChange }: {
  lead: Lead; open: boolean; onToggle: () => void; onClose: () => void
  onStatusChange: (id: number, stage: string) => void
}) {
  return (
    <div className="relative" onClick={e => e.stopPropagation()}>
      <button onClick={onToggle}
        className={`px-2 py-1 rounded text-[10px] font-semibold uppercase tracking-wide border border-transparent hover:border-[#374248] transition-all ${stageClass(lead.pipeline_stage)}`}>
        {STAGE_EMOJI[lead.pipeline_stage]} {stageLabel(lead.pipeline_stage)}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <div className="absolute right-0 top-full mt-1 z-50 bg-[#233138] border border-[#374248] rounded-lg py-1 shadow-xl min-w-[160px] max-h-[60dvh] overflow-y-auto">
            <div className="px-3 py-1.5 text-[10px] text-[#667781] uppercase font-semibold">Set Status</div>
            <div className="border-t border-[#374248]" />
            {QUICK_STATUS.map(key => (
              <button key={key}
                onClick={() => { onStatusChange(lead.id, key); onClose() }}
                className="w-full text-left px-3 py-2 text-xs text-[#e9edef] hover:bg-[#2a3942] transition-colors flex items-center gap-2">
                <span>{STAGE_EMOJI[key]}</span>
                {key.replace(/_/g, ' ')}
              </button>
            ))}
            <div className="border-t border-[#374248]" />
            {PIPELINE_STAGES.filter(s => !QUICK_STATUS.includes(s as any)).map(stage => (
              <button key={stage}
                onClick={() => { onStatusChange(lead.id, stage); onClose() }}
                className="w-full text-left px-3 py-2 text-xs text-[#8696a0] hover:bg-[#2a3942] hover:text-[#e9edef] transition-colors flex items-center gap-2">
                <span>{STAGE_EMOJI[stage]}</span>
                {stage.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function ExpectedPicker({ lead, meta, open, onToggle, onClose, onUpdateLead, full }: {
  lead: Lead; meta: LeadMeta; open: boolean; onToggle: () => void; onClose: () => void
  onUpdateLead: (id: number, data: Partial<Lead>) => void; full?: boolean
}) {
  return (
    <div className="relative" onClick={e => e.stopPropagation()}>
      <button onClick={onToggle}
        className={`${full ? 'w-full text-left' : ''} px-2 py-1 rounded text-[11px] border border-transparent hover:border-[#374248] transition-all ${meta.expected_month ? 'text-[#e9edef] bg-[#202c33]' : 'text-[#667781] italic'}`}>
        {meta.expected_month ? MONTHS[meta.expected_month] ?? `Month ${meta.expected_month}` : '+ Set'}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <div className="absolute right-0 top-full mt-1 z-50 bg-[#233138] border border-[#374248] rounded-lg py-1 shadow-xl min-w-[140px] max-h-[60dvh] overflow-y-auto">
            <div className="px-3 py-1.5 text-[10px] text-[#667781] uppercase font-semibold">Expected Month</div>
            <div className="border-t border-[#374248]" />
            <button onClick={() => { onUpdateLead(lead.id, { metadata_json: '{}' } as Partial<Lead>); onClose() }}
              className="w-full text-left px-3 py-2 text-xs text-[#667781] hover:bg-[#2a3942] transition-colors italic">
              — Not set
            </button>
            {MONTHS.slice(1).map((name, i) => {
              const m = i + 1
              return (
                <button key={m} onClick={() => {
                  onUpdateLead(lead.id, { metadata_json: JSON.stringify({ expected_month: m, expected_year: new Date().getFullYear() }) } as Partial<Lead>)
                  onClose()
                }}
                  className={`w-full text-left px-3 py-2 text-xs hover:bg-[#2a3942] transition-colors ${meta.expected_month === m ? 'text-[#00a884] font-semibold' : 'text-[#e9edef]'}`}>
                  {name}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

export default function LeadsTable({ leads, loading, search, onSearchChange, stageFilter, onStageFilterChange, dateFrom, dateTo, onDateFromChange, onDateToChange, onStatusChange, onSelectLead, onUpdateLead }: Props) {
  const [statusOpen, setStatusOpen] = useState<number | null>(null)
  const [expectedOpen, setExpectedOpen] = useState<number | null>(null)
  const [tooltipLead, setTooltipLead] = useState<number | null>(null)

  const filtered = useMemo(() => {
    let result = leads
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(l =>
        (l.event_title || '').toLowerCase().includes(q) ||
        (l.current_name || '').toLowerCase().includes(q) ||
        (l.current_phone || '').toLowerCase().includes(q) ||
        (l.event_organizer || '').toLowerCase().includes(q)
      )
    }
    if (stageFilter !== 'all') {
      result = result.filter(l => l.pipeline_stage === stageFilter)
    }
    if (dateFrom) {
      const from = new Date(dateFrom)
      result = result.filter(l => { const ts = new Date(l.created_at); return ts >= from })
    }
    if (dateTo) {
      const to = new Date(dateTo)
      to.setHours(23, 59, 59, 999)
      result = result.filter(l => { const ts = new Date(l.created_at); return ts <= to })
    }
    return result
  }, [leads, search, stageFilter, dateFrom, dateTo])

  const toggleStatus = (id: number) => setStatusOpen(statusOpen === id ? null : id)
  const toggleExpected = (id: number) => setExpectedOpen(expectedOpen === id ? null : id)

  return (
    <div className="flex-1 flex flex-col bg-[#0b141a] overflow-hidden">
      {/* Filter bar */}
      <div className="shrink-0 bg-[#111b21] border-b border-[#222d34] px-3 sm:px-4 py-3 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <input type="text" placeholder="🔍 Cari event, kontak, nomor..." value={search} onChange={e => onSearchChange(e.target.value)}
            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none placeholder:text-[#667781]" />
          <select value={stageFilter} onChange={e => onStageFilterChange(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none border-none cursor-pointer sm:min-w-[140px]">
            <option value="all">📊 All Status</option>
            <optgroup label="Sales Status">
              <option value="TODO">📌 To Do</option>
              <option value="FOLLOW_UP">📋 Follow Up</option>
              <option value="GHOSTED">⚫ Ghosted</option>
              <option value="NEXT_YEAR">⚪ Next Year</option>
            </optgroup>
            <optgroup label="Pipeline">
              {PIPELINE_STAGES.filter(s => !['TODO', 'FOLLOW_UP', 'GHOSTED', 'NEXT_YEAR'].includes(s)).map(s => (
                <option key={s} value={s}>{STAGE_EMOJI[s]} {s.replace(/_/g, ' ')}</option>
              ))}
            </optgroup>
          </select>
        </div>
        <div className="flex items-center flex-wrap gap-2 text-xs">
          <span className="text-[#8696a0]">📅 Posted:</span>
          <input type="date" value={dateFrom} onChange={e => onDateFromChange(e.target.value)}
            className="px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none border border-[#374248]" />
          <span className="text-[#667781]">—</span>
          <input type="date" value={dateTo} onChange={e => onDateToChange(e.target.value)}
            className="px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none border border-[#374248]" />
          {(search || stageFilter !== 'all' || dateFrom || dateTo) && (
            <button onClick={() => { onSearchChange(''); onStageFilterChange('all'); onDateFromChange(''); onDateToChange('') }}
              className="px-2.5 py-1 rounded text-[10px] text-[#f15c6d] hover:bg-[#2a3942] transition-colors">
              ✕ Clear filters
            </button>
          )}
          <span className="ml-auto text-[#667781] text-[11px]">{filtered.length} of {leads.length} leads</span>
        </div>
      </div>

      {/* Table (lg+) / card list (mobile) */}
      <div className="flex-1 overflow-auto">
        {loading && leads.length === 0 ? (
          <div className="flex items-center justify-center h-64 text-[#667781] text-sm">Loading...</div>
        ) : (
          <>
            {/* ── Mobile cards ── */}
            <div className="lg:hidden divide-y divide-[#222d34]">
              {filtered.map(lead => {
                const hasChatted = !!((lead as any).last_chat)
                const contacts = lead.contact_persons
                  ? lead.contact_persons.split(';').map(s => s.trim()).filter(Boolean)
                  : []
                const meta = parseMeta(lead)

                return (
                  <div key={lead.id} onClick={() => onSelectLead(lead)}
                    className="px-3 py-3 active:bg-[#1e2a30] transition-colors cursor-pointer">
                    <div className="flex items-start gap-2">
                      <span className="text-base shrink-0 mt-0.5">{STAGE_EMOJI[lead.pipeline_stage] || '📌'}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-[#e9edef] text-[14px] font-medium break-words">{lead.event_title || 'Untitled'}</div>
                        {lead.event_organizer && <div className="text-[11px] text-[#667781] break-words">{lead.event_organizer}</div>}

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <span className="text-[#e9edef]">👤 {lead.current_name || '—'}</span>
                          <span className="text-[#8696a0] font-mono">📱 {lead.current_phone || '—'}</span>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#8696a0]">
                          <span>🗓️ {formatPostedDate(lead.created_at)}</span>
                          <span className={hasChatted ? 'text-[#00a884] font-semibold' : 'text-[#667781]'}>
                            {hasChatted ? '● Chatted' : '○ Not chatted'}
                          </span>
                          {contacts.length > 0 && (
                            <span className="truncate max-w-full">
                              🔗 {contacts[0]}{contacts.length > 1 ? ` +${contacts.length - 1}` : ''}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex items-center gap-2 flex-wrap">
                          <StatusPicker lead={lead} open={statusOpen === lead.id}
                            onToggle={() => toggleStatus(lead.id)} onClose={() => setStatusOpen(null)}
                            onStatusChange={onStatusChange} />
                          <span className="text-[10px] text-[#667781]">Expected:</span>
                          <ExpectedPicker lead={lead} meta={meta} open={expectedOpen === lead.id}
                            onToggle={() => toggleExpected(lead.id)} onClose={() => setExpectedOpen(null)}
                            onUpdateLead={onUpdateLead} />
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* ── Desktop table ── */}
            <table className="hidden lg:table w-full text-sm text-left table-fixed">
              <thead className="sticky top-0 z-10 bg-[#111b21] border-b border-[#222d34]">
                <tr className="text-[11px] text-[#8696a0] uppercase font-semibold tracking-wider">
                  <th className="px-3 py-3 w-[20%]">Event</th>
                  <th className="px-3 py-3 w-[10%]">Contact</th>
                  <th className="px-3 py-3 w-[10%]">Phone</th>
                  <th className="px-3 py-3 w-[11%]">Posted</th>
                  <th className="px-3 py-3 w-[17%]">Contact Chain</th>
                  <th className="px-3 py-3 w-[7%]">Chat</th>
                  <th className="px-3 py-3 w-[12%]">Expected</th>
                  <th className="px-3 py-3 w-[13%]">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(lead => {
                  const hasChatted = !!((lead as any).last_chat)
                  const contacts = lead.contact_persons
                    ? lead.contact_persons.split(';').map(s => s.trim()).filter(Boolean)
                    : []
                  const meta = parseMeta(lead)

                  return (
                    <tr key={lead.id}
                      onClick={() => onSelectLead(lead)}
                      className="border-b border-[#222d34] hover:bg-[#1e2a30] transition-colors cursor-pointer group"
                    >
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span className="text-base shrink-0">{STAGE_EMOJI[lead.pipeline_stage] || '📌'}</span>
                          <div className="min-w-0">
                            <div className="text-[#e9edef] text-[13px] font-medium truncate max-w-[160px]">{lead.event_title || 'Untitled'}</div>
                            {lead.event_organizer && <div className="text-[10px] text-[#667781] truncate max-w-[160px]">{lead.event_organizer}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[#e9edef] text-[12px] truncate max-w-[100px]" title={lead.current_name || ''}>{lead.current_name || '—'}</td>
                      <td className="px-3 py-3 text-[#8696a0] text-[11px] font-mono truncate max-w-[100px]" title={lead.current_phone || ''}>{lead.current_phone || '—'}</td>

                      {/* Posted Date (created_at) */}
                      <td className="px-3 py-3 text-[#8696a0] text-[11px]" title={lead.created_at}>
                        {formatPostedDate(lead.created_at)}
                      </td>

                      {/* Contact Chain */}
                      <td className="px-3 py-3 relative"
                        onMouseEnter={() => setTooltipLead(lead.id)}
                        onMouseLeave={() => setTooltipLead(null)}>
                        {contacts.length > 0 ? (
                          <>
                            <div className="flex items-center gap-1 text-[11px] text-[#8696a0]">
                              <span className="truncate max-w-[120px]">{contacts[0]}</span>
                              {contacts.length > 1 && <span className="text-[#667781] shrink-0">+{contacts.length - 1}</span>}
                            </div>
                            {tooltipLead === lead.id && contacts.length > 1 && (
                              <div className="absolute bottom-full left-0 mb-1 z-50 bg-[#233138] border border-[#374248] rounded-lg py-2 px-3 shadow-xl min-w-[200px] max-w-[280px]">
                                <div className="text-[10px] text-[#667781] uppercase font-semibold mb-1">Contact Chain</div>
                                <div className="space-y-1">
                                  {contacts.map((c, i) => (
                                    <div key={i} className="text-[11px] text-[#e9edef] flex items-center gap-1.5">
                                      <span className="w-1 h-1 rounded-full bg-[#00a884] shrink-0" />
                                      {c}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-[#667781] text-[11px]">—</span>
                        )}
                      </td>

                      {/* Chatted */}
                      <td className="px-3 py-3">
                        {hasChatted ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#00a884] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#00a884]" />
                            Y
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#667781]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#667781]" />
                            N
                          </span>
                        )}
                      </td>

                      {/* Expected Date */}
                      <td className="px-3 py-3">
                        <ExpectedPicker lead={lead} meta={meta} open={expectedOpen === lead.id} full
                          onToggle={() => toggleExpected(lead.id)} onClose={() => setExpectedOpen(null)}
                          onUpdateLead={onUpdateLead} />
                      </td>

                      {/* Status */}
                      <td className="px-3 py-3">
                        <StatusPicker lead={lead} open={statusOpen === lead.id}
                          onToggle={() => toggleStatus(lead.id)} onClose={() => setStatusOpen(null)}
                          onStatusChange={onStatusChange} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </>
        )}

        {!loading && filtered.length === 0 && (
          <div className="flex items-center justify-center h-64 text-[#667781] text-sm">No leads match your filters.</div>
        )}
      </div>
    </div>
  )
}
