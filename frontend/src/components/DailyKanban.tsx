import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'
import type { DailyKanbanResponse, DailyKanbanLead } from '../types'
import InteractionLogger from './InteractionLogger'

// Daily kanban columns (weekly buckets + Approached). Drag a card into a column
// to log an interaction; click a card to open the interaction logger.
const COLS = [
  { key: 'approached', label: 'Approached', icon: '📨', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  { key: 'follow_up',  label: 'Follow Up',  icon: '📋', color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30' },
  { key: 'gmeet',      label: 'Gmeet',      icon: '🟢', color: 'bg-green-500/20 text-green-300 border-green-500/30' },
  { key: 'next_year',  label: 'Next Year',  icon: '⚪', color: 'bg-gray-500/20 text-gray-300 border-gray-500/30' },
  { key: 'ghosted',    label: 'Ghosted',    icon: '⚫', color: 'bg-red-500/20 text-red-300 border-red-500/30' },
  { key: 'deal',       label: 'Deal',       icon: '✅', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
]

export default function DailyKanban({ start, end }: { start: string; end: string }) {
  const [data, setData] = useState<DailyKanbanResponse | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [loggerLead, setLoggerLead] = useState<DailyKanbanLead | null>(null)

  const load = useCallback(() => {
    api.getDailyKanban(start, end)
      .then(d => {
        setData(d)
        setExpanded(prev => prev.size ? prev : new Set(d.days.slice(0, 1).map(x => x.date)))  // auto-open newest
      })
      .catch(() => {})
  }, [start, end])

  useEffect(() => { load() }, [load])

  function toggle(date: string) {
    setExpanded(p => { const n = new Set(p); n.has(date) ? n.delete(date) : n.add(date); return n })
  }

  async function onDrop(leadId: number, column: string) {
    try { await api.classifyLead(leadId, column) } finally { load() }
  }

  if (!data) return null
  if (data.days.length === 0) {
    return <div className="text-xs text-[#667781] italic px-1 py-2">No daily activity logged in this period yet. Log interactions on a lead and they appear here per day.</div>
  }

  return (
    <div className="space-y-2">
      {data.days.map(day => {
        const isOpen = expanded.has(day.date)
        return (
          <div key={day.date} className="border border-[#222d34] rounded-lg overflow-hidden">
            <button onClick={() => toggle(day.date)}
              className="w-full flex items-center justify-between px-4 py-2 bg-[#1a252c] hover:bg-[#202c33] transition-colors">
              <span className="text-sm font-semibold text-[#e9edef]">{isOpen ? '▼' : '▶'} 📅 {day.date}</span>
              <span className="flex items-center gap-1.5 text-[10px] flex-wrap justify-end">
                <span className="text-[#8696a0]">{day.total} leads</span>
                {COLS.map(c => (day.columns[c.key]?.length
                  ? <span key={c.key} className={`px-1.5 py-0.5 rounded border ${c.color}`}>{c.icon} {day.columns[c.key].length}</span>
                  : null))}
              </span>
            </button>

            {isOpen && (
              <div className="p-3">
                {/* tiles */}
                <div className="grid grid-cols-7 gap-2 mb-3">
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

                {/* columns (drag targets) */}
                <div className="grid grid-cols-6 gap-2">
                  {COLS.map(c => (
                    <div key={c.key}
                      onDragOver={e => e.preventDefault()}
                      onDrop={e => { e.preventDefault(); const id = Number(e.dataTransfer.getData('leadId')); if (id) onDrop(id, c.key) }}
                      className="bg-[#0b141a] rounded-lg p-2 min-h-[70px] border border-[#222d34]">
                      <div className={`text-[10px] font-semibold mb-2 px-2 py-0.5 rounded-full inline-block border ${c.color}`}>
                        {c.icon} {c.label}
                      </div>
                      <div className="space-y-1">
                        {(day.columns[c.key] || []).map(l => (
                          <div key={l.id} draggable
                            onDragStart={e => e.dataTransfer.setData('leadId', String(l.id))}
                            onClick={() => setLoggerLead(l)}
                            title="Click to log · drag to reclassify"
                            className="text-[11px] text-[#d1d7db] bg-[#202c33] rounded px-2 py-1 cursor-pointer hover:bg-[#2a3942] border border-transparent hover:border-[#00a884] truncate">
                            {l.organizer || l.title}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}

      {/* interaction logger modal */}
      {loggerLead && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4"
          onClick={() => { setLoggerLead(null); load() }}>
          <div className="bg-[#1f2c33] rounded-xl p-5 w-[560px] max-w-[95vw] border border-[#222d34]"
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-[#e9edef]">🗂️ {loggerLead.organizer || loggerLead.title}</h3>
              <button onClick={() => { setLoggerLead(null); load() }}
                className="text-[#8696a0] hover:text-[#e9edef] text-xs">Close</button>
            </div>
            <InteractionLogger leadId={loggerLead.id} onChanged={load} />
          </div>
        </div>
      )}
    </div>
  )
}
