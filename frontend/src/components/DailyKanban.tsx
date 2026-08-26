import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'
import type { DailyKanbanResponse, DailyKanbanLead, Lead } from '../types'
import InteractionLogger from './InteractionLogger'
import DealInfoEditor from './DealInfoEditor'
import { TAG_LABEL } from '../sopTags'
import ReasonPicker from './ReasonPicker'

const tagLabel = (t?: string | null) =>
  t ? (TAG_LABEL[t] || ({ ghosted: 'Ghosted', deal: 'Deal', rejected: 'Rejected' } as Record<string, string>)[t] || t) : '—'

// Per-tag icon + color for the aesthetic hover tooltip.
const TAG_META: Record<string, { icon: string; cls: string }> = {
  no_reply:           { icon: '📭', cls: 'bg-blue-500/25 text-blue-200 border-blue-400/50' },
  send_pdf_link:      { icon: '📄', cls: 'bg-sky-500/25 text-sky-200 border-sky-400/50' },
  receive_client_pdf: { icon: '📥', cls: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50' },
  first_hand_given:   { icon: '🤝', cls: 'bg-teal-500/25 text-teal-200 border-teal-400/50' },
  fu_needed:          { icon: '📋', cls: 'bg-yellow-500/25 text-yellow-200 border-yellow-400/50' },
  wait_client:        { icon: '⌛', cls: 'bg-amber-500/25 text-amber-200 border-amber-400/50' },
  gmeet_proposed:     { icon: '📹', cls: 'bg-green-500/25 text-green-200 border-green-400/50' },
  gmeet_align:        { icon: '✅', cls: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50' },
  event_not_prepared: { icon: '🗓️', cls: 'bg-gray-500/25 text-gray-200 border-gray-400/50' },
  ghosted:            { icon: '⚫', cls: 'bg-red-500/25 text-red-200 border-red-400/50' },
  deal:               { icon: '🏆', cls: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50' },
  rejected:           { icon: '🚫', cls: 'bg-rose-500/25 text-rose-200 border-rose-400/50' },
}
const tipFor = (t?: string | null) =>
  (t && TAG_META[t]) || { icon: '🗂️', cls: 'bg-[#2a3942] text-[#e9edef] border-[#3e4a52]' }

// Touch devices fire mouseenter on tap and never fire mouseleave, which leaves
// the hover tooltip stuck on screen. Only show it on real hover-capable pointers.
const canHover = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches

// Daily kanban columns (weekly buckets + Approached). Drag a card into a column
// to log an interaction; click a card to open the interaction logger.
const COLS = [
  { key: 'approached', label: 'Approached', icon: '📨', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  { key: 'follow_up',  label: 'Follow Up',  icon: '📋', color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30' },
  { key: 'gmeet',      label: 'Gmeet',      icon: '🟢', color: 'bg-green-500/20 text-green-300 border-green-500/30' },
  { key: 'next_year',  label: 'Next Year',  icon: '⚪', color: 'bg-gray-500/20 text-gray-300 border-gray-500/30' },
  { key: 'ghosted',    label: 'Ghosted',    icon: '⚫', color: 'bg-red-500/20 text-red-300 border-red-500/30' },
  { key: 'deal',       label: 'Deal',       icon: '✅', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  { key: 'rejected',   label: 'Rejected',   icon: '🚫', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
]
// Deal + Rejected share the last grid column (stacked rows); the rest get their own column.
const ROW_COLS = COLS.filter(c => c.key !== 'deal' && c.key !== 'rejected')
const STACK_COLS = COLS.filter(c => c.key === 'deal' || c.key === 'rejected')

export default function DailyKanban({ start, end }: { start: string; end: string }) {
  const [data, setData] = useState<DailyKanbanResponse | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [loggerTarget, setLoggerTarget] = useState<{ lead: DailyKanbanLead; date: string } | null>(null)
  const [addDate, setAddDate] = useState<string | null>(null)
  const [rejectPrompt, setRejectPrompt] = useState<{ leadId: number; date: string } | null>(null)
  const [showDeal, setShowDeal] = useState(false)
  const [dealLead, setDealLead] = useState<Lead | null>(null)
  const [tip, setTip] = useState<{ tags: string[]; x: number; y: number } | null>(null)

  // Tags to show in the hover tooltip: the lead's active-state tags (latest first),
  // falling back to its last activity tag (e.g. historical/backfilled leads).
  const tipTags = (l: DailyKanbanLead) =>
    (l.tags && l.tags.length ? l.tags : (l.last_tag ? [l.last_tag] : []))

  const today = new Date().toLocaleDateString('en-CA')  // YYYY-MM-DD (local)
  const includesToday = start <= today && today <= end
  // Date used when logging from the weekly summary (today if within period, else period end).
  const logDate = includesToday ? today : end

  function openLogger(lead: DailyKanbanLead, date: string) {
    setShowDeal(false); setDealLead(null); setTip(null); setLoggerTarget({ lead, date })
  }
  async function toggleDeal() {
    if (!showDeal && !dealLead && loggerTarget) {
      try { setDealLead(await api.getLead(loggerTarget.lead.id)) } catch { /* ignore */ }
    }
    setShowDeal(v => !v)
  }

  const load = useCallback(() => {
    api.getDailyKanban(start, end)
      .then(d => {
        setData(d)
        // daily breakdown starts collapsed (use Expand all / click a day to open)
      })
      .catch(() => {})
  }, [start, end, includesToday])

  useEffect(() => { load() }, [load])

  function toggle(date: string) {
    setExpanded(p => { const n = new Set(p); n.has(date) ? n.delete(date) : n.add(date); return n })
  }
  const expandAll = () => setExpanded(new Set((data?.days || []).map(d => d.date)))
  const collapseAll = () => setExpanded(new Set())

  async function onDrop(leadId: number, column: string, date: string) {
    // Rejected requires a reason — hold the drop and ask before logging it.
    if (column === 'rejected') { setRejectPrompt({ leadId, date }); return }
    try { await api.classifyLead(leadId, column, date) } finally { load() }
  }

  async function confirmReject(reasons: string[]) {
    if (!rejectPrompt) return
    const { leadId, date } = rejectPrompt
    setRejectPrompt(null)
    try { await api.classifyLead(leadId, 'rejected', date, reasons) } finally { load() }
  }

  // Touch-friendly equivalent of dragging a card into a column. HTML5 drag
  // events never fire for touch input (real phones, and Chrome's device-
  // emulation mode), so the logger modal — which opens on tap — carries the
  // same action. Routed through onDrop so Rejected still asks for reasons.
  async function moveFromModal(column: string) {
    if (!loggerTarget) return
    const { lead, date } = loggerTarget
    setLoggerTarget(null)
    await onDrop(lead.id, column, date)
  }

  // Remove a mistakenly-added lead from a day's board (undoes that day's entries).
  async function removeFromDay(leadId: number, date: string) {
    if (!window.confirm(`Remove this lead from the board for ${date}?`)) return
    try { await api.removeLeadFromDay(leadId, date) } finally { setLoggerTarget(null); load() }
  }

  // Add a lead onto a specific day's board (Approached), logged with its source.
  async function addLead(leadId: number, source: 'database' | 'manual') {
    if (addDate) await api.addToBoard(leadId, addDate, source)
    setAddDate(null); load()
  }

  if (!data) return null

  // One column of the weekly summary (reused so Deal/Rejected can stack in one grid cell)
  const weekCell = (c: typeof COLS[number]) => {
    const items = data.week.columns[c.key] || []
    return (
      <div key={c.key}>
        <div className={`text-[11px] font-semibold mb-2 px-2 py-0.5 rounded-full inline-block border ${c.color}`}>
          {c.icon} {c.label} ({items.length})
        </div>
        {items.length === 0 && <div className="text-[11px] text-[#667781] italic px-1">—</div>}
        <ol className="list-none space-y-0.5">
          {items.map((l, i) => (
            <li key={l.id} onClick={() => openLogger(l, logDate)}
              onMouseEnter={e => { const t = tipTags(l); canHover() && t.length && setTip({ tags: t, x: e.clientX, y: e.clientY }) }}
              onMouseMove={e => setTip(t => t ? { ...t, x: e.clientX, y: e.clientY } : t)}
              onMouseLeave={() => setTip(null)}
              className="text-[11px] text-[#d1d7db] px-1 py-0.5 hover:bg-[#2a3942] rounded cursor-pointer flex gap-1.5">
              <span className="text-[#667781] shrink-0">{i + 1}.</span>
              <span className="truncate hover:text-[#00a884]">
                {l.title || l.organizer}{l.organizer && l.title ? ` · ${l.organizer}` : ''}
              </span>
            </li>
          ))}
        </ol>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {/* Weekly summary — AUTO from the Kanban activity, read-only (updates only when the daily kanban changes) */}
      <div className="border-b border-[#222d34] pb-4 mb-1">
        <div className="text-xs font-semibold text-[#8696a0] uppercase tracking-wide mb-2">📊 This Week (auto)</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 mb-3">
          <div className="bg-[#2a3942] rounded-lg p-2 border border-[#3e4a52]">
            <div className="text-[10px] text-[#8696a0] uppercase tracking-wide">Total Leads</div>
            <div className="text-lg font-bold text-[#e9edef] mt-0.5">{data.week.total}</div>
          </div>
          {COLS.map(c => (
            <div key={c.key} className={`rounded-lg p-2 border ${c.color}`}>
              <div className="text-[10px] uppercase tracking-wide opacity-80">{c.icon} {c.label}</div>
              <div className="text-lg font-bold mt-0.5">{data.week.columns[c.key]?.length || 0}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {ROW_COLS.map(c => weekCell(c))}
          {/* Deal + Rejected stacked in the same column */}
          <div className="space-y-3">{STACK_COLS.map(c => weekCell(c))}</div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold text-[#8696a0] uppercase tracking-wide">🗓️ Daily Breakdown</div>
        {data.days.length > 1 && (
          <div className="flex gap-1">
            <button onClick={expandAll} className="px-2 py-0.5 rounded text-[10px] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33]">Expand all</button>
            <button onClick={collapseAll} className="px-2 py-0.5 rounded text-[10px] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33]">Collapse all</button>
          </div>
        )}
      </div>

      {data.days.length === 0 && (
        <div className="text-xs text-[#667781] italic px-1 py-2">
          No daily activity logged in this period yet. {includesToday ? 'Use “+ Add” on a day, or log interactions on a lead.' : 'Log interactions on a lead and they appear here per day.'}
        </div>
      )}

      {data.days.map(day => {
        const isOpen = expanded.has(day.date)
        return (
          <div key={day.date} className="border border-[#222d34] rounded-lg overflow-hidden">
            <div className="w-full flex items-center justify-between flex-wrap gap-y-1 px-2 sm:px-4 py-2 bg-[#1a252c]">
              <button onClick={() => toggle(day.date)}
                className="flex items-center gap-2 text-sm font-semibold text-[#e9edef] flex-1 text-left hover:text-[#00a884] transition-colors">
                {isOpen ? '▼' : '▶'} 📅 {day.date}
                <span className="text-[10px] text-[#8696a0] font-normal">{day.total} leads</span>
              </button>
              <span className="flex items-center gap-1.5 text-[10px] flex-wrap justify-end">
                {COLS.map(c => (day.columns[c.key]?.length
                  ? <span key={c.key} className={`px-1.5 py-0.5 rounded border ${c.color}`}>{c.icon} {day.columns[c.key].length}</span>
                  : null))}
                <button onClick={() => setAddDate(day.date)}
                  className="px-2 py-0.5 rounded bg-[#00a884] text-white font-semibold hover:bg-[#06cf9c]">+ Add</button>
              </span>
            </div>

            {isOpen && (
              <div className="p-3">
                {/* tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 mb-3">
                  <div className="bg-[#2a3942] rounded-lg p-2 border border-[#3e4a52]">
                    <div className="text-[10px] text-[#8696a0] uppercase tracking-wide">Total Leads</div>
                    <div className="text-lg font-bold text-[#e9edef] mt-0.5">{day.total}</div>
                  </div>
                  {COLS.map(c => (
                    <div key={c.key} className={`rounded-lg p-2 border ${c.color}`}>
                      <div className="text-[10px] uppercase tracking-wide opacity-80">{c.icon} {c.label}</div>
                      <div className="text-lg font-bold mt-0.5">{day.columns[c.key]?.length || 0}</div>
                    </div>
                  ))}
                </div>

                {/* columns (drag targets) — Deal + Rejected stack in the last column */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
                  {(() => {
                    const dayCell = (c: typeof COLS[number], minH: string) => (
                    <div key={c.key}
                      onDragOver={e => e.preventDefault()}
                      onDrop={e => { e.preventDefault(); const id = Number(e.dataTransfer.getData('leadId')); if (id) onDrop(id, c.key, day.date) }}
                      className={`bg-[#0b141a] rounded-lg p-2 ${minH} border border-[#222d34]`}>
                      <div className={`text-[10px] font-semibold mb-2 px-2 py-0.5 rounded-full inline-block border ${c.color}`}>
                        {c.icon} {c.label}
                      </div>
                      <div className="space-y-1">
                        {(day.columns[c.key] || []).map(l => {
                          const dt = c.key === 'gmeet' ? l.gmeet : c.key === 'follow_up' ? l.fu : null
                          const overdue = !!dt && dt.slice(0, 10) <= today
                          return (
                          <div key={l.id} draggable
                            onDragStart={e => e.dataTransfer.setData('leadId', String(l.id))}
                            onMouseEnter={e => { const t = tipTags(l); canHover() && t.length && setTip({ tags: t, x: e.clientX, y: e.clientY }) }}
                            onMouseMove={e => setTip(t => t ? { ...t, x: e.clientX, y: e.clientY } : t)}
                            onMouseLeave={() => setTip(null)}
                            className="group flex items-start gap-1 text-[11px] bg-[#202c33] rounded px-2 py-1 border border-transparent hover:border-[#00a884]">
                            <div onClick={() => openLogger(l, day.date)}
                              className="flex-1 min-w-0 cursor-pointer">
                              <div className="text-[#e9edef] truncate font-medium">{l.title || l.organizer}</div>
                              {l.organizer && l.title && <div className="text-[10px] text-[#8696a0] truncate">🏫 {l.organizer}</div>}
                              {dt && (
                                <div className={`text-[10px] ${overdue ? 'text-red-400 font-semibold' : 'text-[#53bdeb]'}`}>
                                  {c.key === 'gmeet' ? '📅' : (overdue ? '🔴' : '⏰')} {dt.replace('T', ' ')}
                                </div>
                              )}
                            </div>
                            <button onClick={e => { e.stopPropagation(); removeFromDay(l.id, day.date) }}
                              title="Remove from board (mistake)"
                              className="opacity-0 group-hover:opacity-100 text-[#8696a0] hover:text-red-400 shrink-0">✕</button>
                          </div>
                        )})}
                      </div>
                    </div>
                    )
                    return (
                      <>
                        {ROW_COLS.map(c => dayCell(c, 'min-h-[70px]'))}
                        <div className="space-y-2">
                          {STACK_COLS.map(c => dayCell(c, 'min-h-[30px]'))}
                        </div>
                      </>
                    )
                  })()}
                </div>
              </div>
            )}
          </div>
        )
      })}

      {/* add-lead modal */}
      {addDate && <AddLeadModal date={addDate} onClose={() => setAddDate(null)} onAdd={addLead} />}

      {/* reject-reason modal — reason is required, drop is discarded on cancel (nothing was saved yet) */}
      {rejectPrompt && <RejectReasonModal onCancel={() => setRejectPrompt(null)} onConfirm={confirmReject} />}

      {/* interaction logger modal */}
      {loggerTarget && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4"
          onClick={() => { setLoggerTarget(null); load() }}>
          <div className="bg-[#1f2c33] rounded-xl p-3 sm:p-5 w-full sm:w-[680px] max-w-[95vw] max-h-[88dvh] overflow-y-auto border border-[#222d34]"
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-[#e9edef] min-w-0 break-words">
                {loggerTarget.lead.title || loggerTarget.lead.organizer}
                {loggerTarget.lead.organizer && loggerTarget.lead.title &&
                  <span className="text-[11px] text-[#8696a0] font-normal ml-2">🏫 {loggerTarget.lead.organizer}</span>}
                <span className="text-[10px] text-[#667781] font-normal ml-2">· {loggerTarget.date}</span></h3>
              <button onClick={() => { setLoggerTarget(null); load() }}
                className="text-[#8696a0] hover:text-[#e9edef] text-xs">Close</button>
            </div>

            {/* Move to column — the tap-driven path, since drag needs a mouse */}
            <div className="mb-3 pb-3 border-b border-[#222d34]">
              <div className="text-[10px] text-[#667781] uppercase tracking-wide font-semibold mb-1.5">Move to</div>
              <div className="flex flex-wrap gap-1.5">
                {COLS.map(c => (
                  <button key={c.key} onClick={() => moveFromModal(c.key)}
                    className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition-colors hover:brightness-125 ${c.color}`}>
                    {c.icon} {c.label}
                  </button>
                ))}
              </div>
            </div>

            <InteractionLogger leadId={loggerTarget.lead.id} atDate={loggerTarget.date} onChanged={load} />

            {/* Deal Info — same field as the legacy manual-list modal (leads.deal_info) */}
            <div className="mt-3 pt-3 border-t border-[#222d34]">
              <button onClick={toggleDeal}
                className="text-xs font-semibold text-[#e9edef] hover:text-[#00a884]">
                {showDeal ? '▼' : '▶'} 📝 Deal Info
              </button>
              {showDeal && (dealLead
                ? <div className="mt-3"><DealInfoEditor lead={dealLead} showLeadInfo /></div>
                : <div className="mt-2 text-[11px] text-[#667781] italic">Loading…</div>)}
            </div>

            <div className="mt-3 pt-3 border-t border-[#222d34] flex justify-end">
              <button onClick={() => removeFromDay(loggerTarget.lead.id, loggerTarget.date)}
                className="text-[11px] text-red-400 hover:text-red-300">🗑️ Remove from board ({loggerTarget.date})</button>
            </div>
          </div>
        </div>
      )}

      {/* aesthetic hover tooltip — all active tags, latest on top ("Last:"), colored per tag */}
      {tip && tip.tags.length > 0 && (
        <div className="fixed z-[80] pointer-events-none" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          <div className="bg-[#1f2c33] border border-[#3e4a52] rounded-lg p-1.5 shadow-2xl space-y-1 min-w-[130px]">
            {tip.tags.map((t, i) => (
              <div key={t} className={`flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md border ${tipFor(t).cls}`}>
                <span>{tipFor(t).icon}</span>
                {i === 0 && <span className="opacity-60">Last:</span>}
                <span>{tagLabel(t)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Add a lead to a day's kanban: pick an existing lead (searchable) or create one manually.
function AddLeadModal({ date, onClose, onAdd }: { date: string; onClose: () => void; onAdd: (leadId: number, source: 'database' | 'manual') => void }) {
  const [mode, setMode] = useState<'db' | 'manual'>('db')
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<Lead[]>([])
  const [manualName, setManualName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (mode !== 'db') return
    let alive = true
    const t = setTimeout(() => {
      api.listLeads('all', search, 1, 20).then(r => { if (alive) setResults(r.leads) }).catch(() => {})
    }, 200)
    return () => { alive = false; clearTimeout(t) }
  }, [search, mode])

  async function createManual() {
    if (!manualName.trim() || busy) return
    setBusy(true)
    try {
      const lead = await api.createLead({ event_title: manualName.trim() })
      onAdd(lead.id, 'manual')
    } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-[#1f2c33] rounded-xl p-4 sm:p-5 w-full sm:w-[520px] max-w-[95vw] max-h-[85dvh] flex flex-col border border-[#222d34]"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-[#e9edef]">+ Add Lead → {date} (Approached)</h3>
          <button onClick={onClose} className="text-[#8696a0] hover:text-[#e9edef] text-xs">Close</button>
        </div>

        <div className="flex gap-1 mb-3">
          <button onClick={() => setMode('db')}
            className={`px-3 py-1 rounded text-xs font-medium ${mode === 'db' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:bg-[#202c33]'}`}>
            🔎 From Database
          </button>
          <button onClick={() => setMode('manual')}
            className={`px-3 py-1 rounded text-xs font-medium ${mode === 'manual' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:bg-[#202c33]'}`}>
            ✍️ Manual
          </button>
        </div>

        {mode === 'db' ? (
          <>
            <input autoFocus value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search leads by name / organizer / phone…"
              className="w-full mb-2 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none" />
            <div className="overflow-y-auto flex-1 space-y-1">
              {results.map(l => (
                <button key={l.id} onClick={() => onAdd(l.id, 'database')}
                  className="w-full text-left px-3 py-2 rounded-lg bg-[#0b141a] hover:bg-[#202c33] border border-[#222d34] hover:border-[#00a884] text-sm text-[#d1d7db]">
                  <div className="font-medium">{l.event_title}</div>
                  <div className="text-[11px] text-[#8696a0]">{l.event_organizer || '—'} · {l.current_phone || 'no phone'} · {l.pipeline_stage?.replace(/_/g, ' ')}</div>
                </button>
              ))}
              {results.length === 0 && <div className="text-xs text-[#667781] italic px-1 py-2">No matching leads.</div>}
            </div>
          </>
        ) : (
          <>
            <label className="text-[11px] text-[#8696a0] block mb-1">EO / Event name</label>
            <input autoFocus value={manualName} onChange={e => setManualName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && createManual()}
              placeholder="e.g. SMA XYZ Festival"
              className="w-full mb-2 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none" />
            <div className="text-[10px] text-[#667781] mb-3">Other attributes (phone, contacts, deal info) can be filled in later from the lead.</div>
            <button onClick={createManual} disabled={!manualName.trim() || busy}
              className="px-4 py-2 rounded-lg bg-[#00a884] text-white text-sm font-semibold hover:bg-[#06cf9c] disabled:opacity-50">
              {busy ? 'Creating…' : 'Create & Add to Today'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function RejectReasonModal({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: (reasons: string[]) => void }) {
  const [options, setOptions] = useState<string[]>(['Other'])
  const [reasons, setReasons] = useState<string[]>([])
  const valid = reasons.length > 0

  useEffect(() => {
    api.getRejectionReasons().then(r => setOptions(r.reasons)).catch(() => {})
  }, [])

  return (
    <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4" onClick={onCancel}>
      <div className="bg-[#1f2c33] rounded-xl p-4 sm:p-5 w-full sm:w-[420px] max-w-[95vw] border border-[#222d34]"
        onClick={e => e.stopPropagation()}>
        <h3 className="text-sm font-bold text-[#e9edef] mb-1">🚫 Why is this lead rejected?</h3>
        <div className="text-[11px] text-[#8696a0] mb-3">Pick one or more reasons — it powers the Conversion Analytics rejection breakdown. Edit the option list from the analytics page.</div>

        <ReasonPicker options={options} initial={[]} onChange={setReasons} autoFocusOther />

        <div className="flex justify-end gap-2 mt-3">
          <button onClick={onCancel}
            className="px-3 py-2 rounded-lg text-xs font-semibold text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors">
            Cancel
          </button>
          <button onClick={() => valid && onConfirm(reasons)} disabled={!valid}
            className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-50 transition-colors">
            Confirm Rejection
          </button>
        </div>
      </div>
    </div>
  )
}
