import { useState, useEffect, useMemo } from 'react'
import { api } from '../api'
import type { ActivityRow } from '../types'
import { TAG_LABEL } from '../sopTags'

const tagLabel = (t?: string | null) =>
  t ? (TAG_LABEL[t] || ({ ghosted: 'Ghosted', deal: 'Deal' } as Record<string, string>)[t] || t) : ''

// Normalize timestamp for display (handles ISO 'T'/microseconds + plain formats).
const fmtWhen = (s: string) => (s || '').replace('T', ' ').slice(0, 19)

function describe(a: ActivityRow): { icon: string; text: string } {
  const tl = tagLabel(a.tag)
  switch (a.action) {
    case 'add_to_board': return { icon: '🟢', text: `Added lead to board (${a.detail || ''})` }
    case 'move': return { icon: '🔀', text: `Moved to ${a.detail || tl}` }
    case 'add_state': return { icon: '➕', text: `Added: ${tl}` }
    case 'remove_state': return { icon: '➖', text: `Removed: ${tl}` }
    case 'stage_advance': return { icon: '⬆️', text: `Stage → ${(a.detail || '').replace(/_/g, ' ')}` }
    case 'classify': return { icon: '🔀', text: `Classified: ${tl || (a.detail || '')}` }
    case 'set_fu': return { icon: '⏰', text: `Set follow-up (${tl})` }
    case 'set_gmeet': return { icon: '📅', text: `Set GMeet (${tl})` }
    case 'edit_state': return { icon: '✏️', text: `Edited: ${tl}` }
    default: return { icon: '•', text: a.action }
  }
}

// /salesreport/history — the persisted Activity History (lead_activity):
// what changed, when, and by whom.
export default function ActivityHistory({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<ActivityRow[]>([])
  const [loading, setLoading] = useState(true)
  const [date, setDate] = useState('')
  const [person, setPerson] = useState('')

  useEffect(() => {
    setLoading(true)
    api.getActivity(date ? { date } : undefined)
      .then(setRows).catch(() => {}).finally(() => setLoading(false))
  }, [date])

  const people = useMemo(
    () => [...new Set(rows.map(r => r.user_name).filter(Boolean))] as string[],
    [rows])
  const filtered = person ? rows.filter(r => r.user_name === person) : rows

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#0b141a]">
      <div className="flex items-center justify-between flex-wrap gap-2 px-3 sm:px-6 py-3 sm:py-4 border-b border-[#222d34]">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onBack}
            className="text-sm text-[#8696a0] hover:text-[#e9edef]">← Sales Report</button>
          <h1 className="text-base sm:text-xl font-bold text-[#e9edef]">🕓 Activity History</h1>
        </div>
        <div className="flex items-center gap-2 text-sm flex-wrap">
          <input type="date" value={date} onChange={e => setDate(e.target.value)}
            className="bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-1.5 border border-[#222d34] text-sm" />
          {date && <button onClick={() => setDate('')} className="text-xs text-[#8696a0] hover:text-[#e9edef]">clear</button>}
          <select value={person} onChange={e => setPerson(e.target.value)}
            className="bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-1.5 border border-[#222d34] text-sm">
            <option value="">All salespeople</option>
            {people.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4">
        <div className="text-xs text-[#8696a0] mb-2">{filtered.length} entries</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-[#8696a0] border-b border-[#222d34]">
                <th className="py-2 pr-4 font-semibold">When</th>
                <th className="py-2 pr-4 font-semibold">Salesperson</th>
                <th className="py-2 pr-4 font-semibold">Lead</th>
                <th className="py-2 pr-4 font-semibold">Change</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => {
                const d = describe(a)
                return (
                  <tr key={a.id} className="border-b border-[#1a252c] hover:bg-[#141f26]">
                    <td className="py-2 pr-4 text-[#8696a0] whitespace-nowrap">
                      {fmtWhen(a.created_at)}
                      {a.event_date && a.event_date !== fmtWhen(a.created_at).slice(0, 10) && (
                        <span className="text-[10px] text-[#53bdeb] ml-1">· for {a.event_date}</span>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-[#e9edef] whitespace-nowrap">{a.user_name || '—'}</td>
                    <td className="py-2 pr-4">
                      <span className="text-[#e9edef]">{a.event_title || `Lead #${a.lead_id}`}</span>
                      {a.event_organizer && <span className="text-[#8696a0] text-xs"> · {a.event_organizer}</span>}
                    </td>
                    <td className="py-2 pr-4 text-[#d1d7db]">{d.icon} {d.text}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!loading && filtered.length === 0 && (
            <div className="text-center text-[#667781] py-16 text-sm">No activity recorded{date ? ` on ${date}` : ''}.</div>
          )}
        </div>
      </div>
    </div>
  )
}
