import { useState, useEffect } from 'react'
import { api } from '../api'
import type { SalesAnalytics, RejectedLead, FunnelBucketLead, WeeklyFunnelPoint } from '../types'
import ReasonPicker from './ReasonPicker'

// Same colors as the kanban board's cards (DailyKanban's COLS) — Tailwind's
// -500 shade for each column, so a bucket reads the same wherever it appears
// in the app. 'Not Approached' has no kanban column (it's never on the board
// at all), so it gets its own muted neutral instead.
const FUNNEL_SEGMENTS: { key: string; label: string; icon: string; color: string }[] = [
  { key: 'not_approached', label: 'Not Approached', icon: '💤', color: '#374151' },  // gray-700 (muted, off-board)
  { key: 'follow_up',      label: 'Follow Up',      icon: '📋', color: '#eab308' },  // yellow-500
  { key: 'gmeet',          label: 'Gmeet',          icon: '🟢', color: '#22c55e' },  // green-500
  { key: 'next_year',      label: 'Next Year',      icon: '⚪', color: '#6b7280' },  // gray-500
  { key: 'ghosted',        label: 'Ghosted',        icon: '⚫', color: '#ef4444' },  // red-500
  { key: 'deal',           label: 'Deal',           icon: '✅', color: '#10b981' },  // emerald-500
  { key: 'rejected',       label: 'Rejected',       icon: '🚫', color: '#f43f5e' },  // rose-500
]
const WEEKLY_SEGMENTS = FUNNEL_SEGMENTS.slice(1)  // weekly trend excludes not_approached (period-scoped = already-approached activity)
const REASON_COLOR = '#3b82f6'  // blue-500, matches the kanban's Approached column

const pct = (n: number, d: number) => d > 0 ? Math.round((n / d) * 1000) / 10 : 0

export default function ConversionAnalytics({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<SalesAnalytics | null>(null)
  const [reasons, setReasons] = useState<string[]>(['Other'])
  const [hover, setHover] = useState<{ x: number; y: number; label: string; value: string } | null>(null)
  const [savingId, setSavingId] = useState<number | null>(null)
  const [editingReasons, setEditingReasons] = useState(false)
  const [expandedBucket, setExpandedBucket] = useState<string | null>(null)
  const [expandedWeek, setExpandedWeek] = useState<string | null>(null)

  useEffect(() => {
    api.getSalesAnalytics().then(setData).catch(() => {})
    api.getRejectionReasons().then(r => setReasons(r.reasons)).catch(() => {})
  }, [])

  // Edits an already-rejected lead's reasons (backfilling old ones, adding a
  // second reason, fixing a typo) — re-fetches so the reasons chart + list
  // stay in sync with the edit.
  async function saveReasons(leadId: number, reasons: string[]) {
    setSavingId(leadId)
    try {
      await api.updateRejectReasons(leadId, reasons)
      const fresh = await api.getSalesAnalytics()
      setData(fresh)
    } finally {
      setSavingId(null)
    }
  }

  // Free-text notes on a rejection — separate from the structured reasons,
  // saved independently (editing one never clobbers the other, see
  // db.update_rejection_notes / update_rejection_reasons).
  async function saveNotes(leadId: number, notes: string) {
    setSavingId(leadId)
    try {
      await api.updateRejectNotes(leadId, notes)
      const fresh = await api.getSalesAnalytics()
      setData(fresh)
    } finally {
      setSavingId(null)
    }
  }

  async function saveReasonOptions(next: string[], renames: Record<string, string>) {
    const r = await api.updateRejectionReasons(next, renames)
    setReasons(r.reasons)
    setEditingReasons(false)
    if (Object.keys(renames).length > 0) {
      // A rename relabels history server-side — refetch so the breakdown
      // chart + rejected-leads table stop showing the old label.
      const fresh = await api.getSalesAnalytics()
      setData(fresh)
    }
  }

  if (!data) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0b141a] text-[#8696a0] text-sm">Loading analytics…</div>
    )
  }

  const { funnel, rejection_reasons, weekly } = data
  const approachRate = pct(funnel.approached, funnel.total_leads)
  const meetingRate = pct(funnel.ever_gmeet, funnel.approached)
  const decided = funnel.deal + funnel.rejected
  const winRate = pct(funnel.deal, decided)
  const maxReason = Math.max(1, ...rejection_reasons.map(r => r.count))
  const weeklyMax = Math.max(1, ...weekly.map(w => WEEKLY_SEGMENTS.reduce((s, seg) => s + ((w as any)[seg.key] || 0), 0)))

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#0b141a]">
      <div className="flex items-center gap-3 px-3 sm:px-6 py-3 sm:py-4 border-b border-[#222d34]">
        <button onClick={onBack} className="text-sm text-[#8696a0] hover:text-[#e9edef]">← Sales Report</button>
        <h1 className="text-base sm:text-xl font-bold text-[#e9edef]">📈 Conversion Analytics</h1>
      </div>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-6" onMouseLeave={() => setHover(null)}>

        {/* Rate stat tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <RateTile label="Approach Rate" sub={`${funnel.approached} of ${funnel.total_leads} leads`} value={approachRate} />
          <RateTile label="Meeting Rate" sub={`${funnel.ever_gmeet} of ${funnel.approached} approached ever reached Gmeet`} value={meetingRate} />
          <RateTile label="Win Rate" sub={`${funnel.deal} Deal of ${decided} decided (Deal + Rejected)`} value={winRate} />
        </div>

        {/* All-time funnel — part-to-whole stacked bar */}
        <section className="bg-[#1f2c33] rounded-xl p-4 border border-[#222d34]">
          <h2 className="text-sm font-bold text-[#e9edef] mb-1">All-Time Lead Breakdown</h2>
          <div className="text-[11px] text-[#8696a0] mb-4">Every lead in the database, in exactly one bucket. Total: {funnel.total_leads} — click a segment to see its leads.</div>

          <div className="flex h-6 rounded-full overflow-hidden bg-[#0b141a]" style={{ gap: 2 }}>
            {FUNNEL_SEGMENTS.map(seg => {
              const value = (funnel as any)[seg.key] as number
              const width = pct(value, funnel.total_leads)
              if (width <= 0) return null
              return (
                <div key={seg.key}
                  style={{ width: `${width}%`, background: seg.color, opacity: expandedBucket && expandedBucket !== seg.key ? 0.4 : 1 }}
                  onMouseMove={e => setHover({ x: e.clientX, y: e.clientY, label: `${seg.icon} ${seg.label}`, value: `${value} (${width}%)` })}
                  onClick={() => setExpandedBucket(prev => prev === seg.key ? null : seg.key)}
                  className="h-full transition-opacity hover:opacity-80 cursor-pointer" />
              )
            })}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-2 mt-4">
            {FUNNEL_SEGMENTS.map(seg => (
              <button key={seg.key} onClick={() => setExpandedBucket(prev => prev === seg.key ? null : seg.key)}
                className={`flex items-center gap-1.5 text-[11px] rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors ${expandedBucket === seg.key ? 'bg-[#2a3942] text-[#e9edef]' : 'text-[#d1d7db] hover:bg-[#2a3942]/60'}`}>
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: seg.color }} />
                <span>{seg.icon} {seg.label}</span>
                <span className="font-semibold text-[#e9edef]">{(funnel as any)[seg.key]}</span>
              </button>
            ))}
          </div>

          {expandedBucket && (
            <BucketLeadList
              segment={FUNNEL_SEGMENTS.find(s => s.key === expandedBucket)!}
              leads={data.bucket_leads[expandedBucket] || []}
              onClose={() => setExpandedBucket(null)}
            />
          )}
        </section>

        {/* Rejection reasons — single-hue magnitude comparison */}
        <section className="bg-[#1f2c33] rounded-xl p-4 border border-[#222d34]">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h2 className="text-sm font-bold text-[#e9edef]">🚫 Rejection Reasons</h2>
            <button onClick={() => setEditingReasons(true)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] border border-[#222d34] transition-colors whitespace-nowrap">
              ⚙️ Edit Options
            </button>
          </div>
          <div className="text-[11px] text-[#8696a0] mb-4">
            {rejection_reasons.length === 0 ? 'No rejections logged yet.' : `${funnel.rejected} rejected leads — a lead can have more than one reason, so bars can add up to more than ${funnel.rejected}`}
          </div>

          {rejection_reasons.length > 0 && (
            <div className="space-y-2">
              {rejection_reasons.map(r => (
                <div key={r.reason} className="flex items-center gap-2">
                  <div className="w-32 sm:w-40 shrink-0 text-[11px] text-[#d1d7db] truncate" title={r.reason}>{r.reason}</div>
                  <div className="flex-1 h-5 bg-[#0b141a] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${pct(r.count, maxReason)}%`, background: REASON_COLOR }}
                      onMouseMove={e => setHover({ x: e.clientX, y: e.clientY, label: r.reason, value: `${r.count}` })}
                      className="h-full rounded-full flex items-center justify-end pr-2 transition-opacity hover:opacity-80 cursor-default">
                      <span className="text-[10px] font-semibold text-white">{r.count}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Who rejected us — with an editable reason per lead (backfills
              old rejections logged before reason-capture existed). */}
          {data.rejected_leads.length > 0 && (
            <div className="mt-5 pt-4 border-t border-[#222d34] overflow-x-auto">
              <table className="w-full min-w-[800px] text-xs">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wide text-[#8696a0] border-b border-[#222d34]">
                    <th className="py-2 pr-2 font-semibold w-8">#</th>
                    <th className="py-2 pr-3 font-semibold">Client</th>
                    <th className="py-2 pr-3 font-semibold">Contact</th>
                    <th className="py-2 pr-3 font-semibold">Rejected</th>
                    <th className="py-2 pr-3 font-semibold">Reason</th>
                    <th className="py-2 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rejected_leads.map((l, i) => (
                    <RejectedLeadRow key={l.lead_id} no={i + 1} lead={l} reasons={reasons} saving={savingId === l.lead_id}
                      onSave={rs => saveReasons(l.lead_id, rs)} onSaveNotes={n => saveNotes(l.lead_id, n)} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Weekly outcomes — stacked columns over the app's saved periods */}
        <section className="bg-[#1f2c33] rounded-xl p-4 border border-[#222d34]">
          <h2 className="text-sm font-bold text-[#e9edef] mb-1">Weekly Outcomes</h2>
          <div className="text-[11px] text-[#8696a0] mb-4">
            {weekly.length === 0
              ? 'No weekly periods saved yet — create one from Sales Report → "+ New Week".'
              : 'Per saved weekly period, what happened to leads active that week — click a week for the breakdown.'}
          </div>

          {weekly.length > 0 && (
            <>
              <div className="flex items-end gap-2 sm:gap-3 h-40 overflow-x-auto pb-1">
                {weekly.map(w => (
                  <button key={w.period_start}
                    onClick={() => setExpandedWeek(prev => prev === w.period_start ? null : w.period_start)}
                    className="flex flex-col items-center shrink-0" style={{ width: 36 }}>
                    <div className={`flex flex-col-reverse justify-start h-32 w-6 rounded-t overflow-hidden bg-[#0b141a] transition-opacity ${expandedWeek && expandedWeek !== w.period_start ? 'opacity-40' : ''}`} style={{ gap: 2 }}>
                      {WEEKLY_SEGMENTS.map(seg => {
                        const value = (w as any)[seg.key] as number
                        if (!value) return null
                        const height = (value / weeklyMax) * 128
                        return (
                          <div key={seg.key}
                            style={{ height: `${height}px`, background: seg.color }}
                            onMouseMove={e => setHover({
                              x: e.clientX, y: e.clientY,
                              label: `${seg.icon} ${seg.label} · ${w.period_start}`,
                              value: `${value}`,
                            })}
                            className="w-full transition-opacity hover:opacity-80 cursor-default" />
                        )
                      })}
                    </div>
                    <div className={`text-[9px] mt-1 text-center leading-tight ${expandedWeek === w.period_start ? 'text-[#e9edef] font-semibold' : 'text-[#667781]'}`}>{w.period_start.slice(5)}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-2 mt-4">
                {WEEKLY_SEGMENTS.map(seg => (
                  <div key={seg.key} className="flex items-center gap-1.5 text-[11px] text-[#d1d7db]">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: seg.color }} />
                    <span>{seg.icon} {seg.label}</span>
                  </div>
                ))}
              </div>

              {expandedWeek && (() => {
                const w = weekly.find(x => x.period_start === expandedWeek)
                return w ? <WeekDetail week={w} onClose={() => setExpandedWeek(null)} /> : null
              })()}
            </>
          )}
        </section>
      </div>

      {hover && (
        <div className="fixed z-50 pointer-events-none px-2.5 py-1.5 rounded-lg bg-[#0b141a] border border-[#222d34] shadow-xl text-[11px]"
          style={{ left: hover.x + 12, top: hover.y + 12 }}>
          <div className="text-[#8696a0]">{hover.label}</div>
          <div className="text-[#e9edef] font-bold">{hover.value}</div>
        </div>
      )}

      {editingReasons && (
        <EditReasonsModal reasons={reasons} onCancel={() => setEditingReasons(false)} onSave={saveReasonOptions} />
      )}
    </div>
  )
}

function WeekDetail({ week, onClose }: { week: WeeklyFunnelPoint; onClose: () => void }) {
  const decided = week.deal + week.rejected
  const winRate = pct(week.deal, decided)
  const meetRate = pct(week.gmeet, week.approached)

  return (
    <div className="mt-4 pt-4 border-t border-[#222d34]">
      <div className="flex items-center justify-between mb-3">
        <div className="text-xs font-semibold text-[#e9edef]">Week of {week.period_start} → {week.period_end}</div>
        <button onClick={onClose} className="text-[10px] text-[#8696a0] hover:text-[#e9edef]">✕ Close</button>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <MiniStat label="Approached" value={String(week.approached)} />
        <MiniStat label="Win Rate" value={`${winRate}%`} sub={`${week.deal} Deal / ${decided} decided`} />
        <MiniStat label="Gmeet Rate" value={`${meetRate}%`} sub={`${week.gmeet} of ${week.approached}`} />
      </div>

      <div className="space-y-1.5">
        {WEEKLY_SEGMENTS.map(seg => {
          const value = (week as any)[seg.key] as number
          const width = pct(value, week.approached)
          return (
            <div key={seg.key} className="flex items-center gap-2">
              <div className="w-24 shrink-0 text-[10px] text-[#d1d7db] truncate">{seg.icon} {seg.label}</div>
              <div className="flex-1 h-4 bg-[#0b141a] rounded-full overflow-hidden">
                <div style={{ width: `${width}%`, background: seg.color }} className="h-full rounded-full" />
              </div>
              <div className="w-16 shrink-0 text-right text-[10px] text-[#8696a0]">{value} ({width}%)</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-[#202c33] rounded-lg px-3 py-2">
      <div className="text-[9px] text-[#8696a0] uppercase tracking-wide">{label}</div>
      <div className="text-base font-bold text-[#e9edef]">{value}</div>
      {sub && <div className="text-[9px] text-[#667781] mt-0.5">{sub}</div>}
    </div>
  )
}

function BucketLeadList({ segment, leads, onClose }: { segment: { key: string; label: string; icon: string; color: string }; leads: FunnelBucketLead[]; onClose: () => void }) {
  return (
    <div className="mt-4 pt-4 border-t border-[#222d34]">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-semibold text-[#e9edef]">{segment.icon} {segment.label} — {leads.length} lead{leads.length === 1 ? '' : 's'} (oldest first)</div>
        <button onClick={onClose} className="text-[10px] text-[#8696a0] hover:text-[#e9edef]">✕ Close</button>
      </div>
      {leads.length === 0 ? (
        <div className="text-[11px] text-[#667781] italic">No leads in this bucket.</div>
      ) : (
        <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
          {leads.map((l, i) => (
            <div key={l.lead_id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-[#202c33] text-xs">
              <span className="w-6 shrink-0 text-right text-[10px] font-semibold text-[#667781]">{i + 1}.</span>
              <div className="flex-1 min-w-0">
                <div className="text-[#e9edef] font-medium truncate">{l.event_title || '—'}</div>
                {l.event_organizer && <div className="text-[10px] text-[#8696a0] truncate">🏫 {l.event_organizer}</div>}
              </div>
              <div className="text-[#d1d7db] shrink-0 text-right">
                <div>{l.current_name || '—'}</div>
                <div className="text-[10px] text-[#8696a0]">{l.current_phone || '—'}</div>
              </div>
              <div className="w-20 shrink-0 text-right text-[10px] text-[#8696a0]">{(l.at || '').slice(0, 10) || '—'}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function RateTile({ label, sub, value }: { label: string; sub: string; value: number }) {
  return (
    <div className="bg-[#1f2c33] rounded-xl p-3 sm:p-4 border border-[#222d34]">
      <div className="text-[11px] sm:text-xs text-[#8696a0] uppercase tracking-wide">{label}</div>
      <div className="text-2xl sm:text-3xl font-bold text-[#e9edef] mt-1">{value}%</div>
      <div className="text-[10px] text-[#667781] mt-1">{sub}</div>
    </div>
  )
}

function RejectedLeadRow({ no, lead, reasons, saving, onSave, onSaveNotes }: { no: number; lead: RejectedLead; reasons: string[]; saving: boolean; onSave: (reasons: string[]) => void; onSaveNotes: (notes: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<string[]>(lead.reasons)
  const [notes, setNotes] = useState(lead.notes)

  // Leaving edit mode after a successful save round-trips through a refetch —
  // re-sync the draft + fold back to display mode once the new value lands.
  useEffect(() => {
    setDraft(lead.reasons)
    setEditing(false)
  }, [lead.reasons])
  useEffect(() => { setNotes(lead.notes) }, [lead.notes])

  async function handleSave() {
    if (draft.length === 0) return
    await onSave(draft)
  }
  function commitNotes() {
    if (notes !== lead.notes) onSaveNotes(notes)
  }

  return (
    <tr className="border-b border-[#1a252c] align-top">
      <td className="py-2 pr-2 text-[10px] font-semibold text-[#667781]">{no}.</td>
      <td className="py-2 pr-3">
        <div className="text-[#e9edef] font-medium">{lead.event_title || '—'}</div>
        {lead.event_organizer && <div className="text-[10px] text-[#8696a0]">🏫 {lead.event_organizer}</div>}
      </td>
      <td className="py-2 pr-3 text-[#d1d7db]">
        <div>{lead.current_name || '—'}</div>
        <div className="text-[10px] text-[#8696a0]">{lead.current_phone || '—'}</div>
      </td>
      <td className="py-2 pr-3 whitespace-nowrap text-[#8696a0]">{(lead.rejected_at || '').slice(0, 10) || '—'}</td>
      <td className="py-2 min-w-[200px]">
        {!editing ? (
          <div className="flex flex-wrap items-center gap-1">
            {lead.reasons.map(r => (
              <span key={r} className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#202c33] text-[#d1d7db] border border-[#2a3942]">{r}</span>
            ))}
            <button onClick={() => setEditing(true)} disabled={saving}
              className="text-[10px] text-[#8696a0] hover:text-[#00a884] disabled:opacity-50 ml-1">✏️ Edit</button>
          </div>
        ) : (
          <div>
            <ReasonPicker options={reasons} initial={lead.reasons} onChange={setDraft} disabled={saving} />
            <div className="flex gap-2 mt-1">
              <button onClick={() => setEditing(false)} disabled={saving}
                className="px-2 py-1 rounded text-[10px] font-semibold text-[#8696a0] hover:text-[#e9edef] disabled:opacity-50">Cancel</button>
              <button onClick={handleSave} disabled={saving || draft.length === 0}
                className="px-2 py-1 rounded text-[10px] font-semibold bg-[#00a884] text-white hover:bg-[#06cf9c] disabled:opacity-50">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </td>
      <td className="py-2 min-w-[220px]">
        <textarea value={notes} onChange={e => setNotes(e.target.value)}
          onBlur={commitNotes} disabled={saving} rows={2}
          placeholder="Add a note…"
          className="w-full px-2 py-1.5 rounded-lg bg-[#202c33] text-[#e9edef] text-xs outline-none resize-y disabled:opacity-50" />
      </td>
    </tr>
  )
}

function EditReasonsModal({ reasons, onCancel, onSave }: { reasons: string[]; onCancel: () => void; onSave: (reasons: string[], renames: Record<string, string>) => Promise<void> }) {
  // 'Other' is a fixed free-text fallback the backend always keeps — edit the rest.
  // Each item tracks its ORIGINAL value alongside the edited one, so on save we
  // can tell "typed a new value into an existing slot" (a rename — relabel this
  // reason on every already-rejected lead that has it) apart from "added a
  // brand-new slot" (original === '', nothing to relabel).
  const [items, setItems] = useState(reasons.filter(r => r !== 'Other').map(r => ({ original: r, value: r })))
  const [busy, setBusy] = useState(false)

  function updateAt(i: number, value: string) {
    setItems(prev => prev.map((it, idx) => idx === i ? { ...it, value } : it))
  }
  function removeAt(i: number) {
    setItems(prev => prev.filter((_, idx) => idx !== i))
  }
  function addBlank() {
    setItems(prev => [...prev, { original: '', value: '' }])
  }
  async function save() {
    setBusy(true)
    const renames: Record<string, string> = {}
    for (const it of items) {
      if (it.original && it.value.trim() && it.original !== it.value.trim()) renames[it.original] = it.value.trim()
    }
    try { await onSave(items.map(it => it.value), renames) } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4" onClick={onCancel}>
      <div className="bg-[#1f2c33] rounded-xl p-4 sm:p-5 w-full sm:w-[460px] max-w-[95vw] max-h-[85dvh] flex flex-col border border-[#222d34]"
        onClick={e => e.stopPropagation()}>
        <h3 className="text-sm font-bold text-[#e9edef] mb-1">⚙️ Edit Rejection Reasons</h3>
        <div className="text-[11px] text-[#8696a0] mb-3">These options appear in the dropdown when rejecting a lead, and when editing a past rejection.</div>

        <div className="overflow-y-auto flex-1 space-y-2 mb-2">
          {items.map((it, i) => (
            <div key={i} className="flex items-center gap-2">
              <input value={it.value} onChange={e => updateAt(i, e.target.value)}
                placeholder="Reason text…"
                className="flex-1 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none" />
              <button onClick={() => removeAt(i)} title="Remove"
                className="text-[#8696a0] hover:text-red-400 text-sm px-1">✕</button>
            </div>
          ))}
          {items.length === 0 && <div className="text-xs text-[#667781] italic px-1">No custom reasons yet — add one below.</div>}

          <div className="flex items-center gap-2 opacity-60">
            <input value="Other" disabled
              className="flex-1 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none" />
            <span className="text-[10px] text-[#667781] shrink-0 pr-1">always kept</span>
          </div>
        </div>

        <button onClick={addBlank}
          className="text-xs font-semibold text-[#00a884] hover:text-[#06cf9c] text-left mb-3">
          + Add reason
        </button>

        <div className="flex justify-end gap-2">
          <button onClick={onCancel}
            className="px-3 py-2 rounded-lg text-xs font-semibold text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors">
            Cancel
          </button>
          <button onClick={save} disabled={busy}
            className="px-4 py-2 rounded-lg bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c] disabled:opacity-50 transition-colors">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
