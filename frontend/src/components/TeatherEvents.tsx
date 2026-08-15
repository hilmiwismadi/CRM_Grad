import { useEffect, useMemo, useState } from 'react'
import { TEATHER_EVENTS } from '../data/teatherEvents'

const PRIORITY_STORAGE_KEY = 'teather_priority_v1'

function loadPriorities(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PRIORITY_STORAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function openContactChat(opts: { phone: string; name: string | null; eventTitle: string; organizer: string | null }) {
  const params = new URLSearchParams()
  params.set('contact_phone', opts.phone)
  if (opts.name) params.set('contact_name', opts.name)
  params.set('event_title', opts.eventTitle)
  if (opts.organizer) params.set('organizer', opts.organizer)
  window.open(`/?${params.toString()}`, '_blank', 'noopener,noreferrer')
}

export default function TeatherEvents() {
  const [search, setSearch] = useState('')
  const [yearFilter, setYearFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'priority' | 'unmarked'>('all')
  const [priorities, setPriorities] = useState<Record<string, boolean>>(loadPriorities)

  useEffect(() => {
    localStorage.setItem(PRIORITY_STORAGE_KEY, JSON.stringify(priorities))
  }, [priorities])

  const togglePriority = (postNum: string) => {
    setPriorities(prev => {
      const next = { ...prev }
      if (next[postNum]) delete next[postNum]
      else next[postNum] = true
      return next
    })
  }

  const years = useMemo(() => {
    const s = new Set(TEATHER_EVENTS.map(e => e.tahun))
    return Array.from(s).sort()
  }, [])

  const filtered = useMemo(() => {
    let result = TEATHER_EVENTS
    if (yearFilter !== 'all') {
      result = result.filter(e => e.tahun === yearFilter)
    }
    if (priorityFilter === 'priority') {
      result = result.filter(e => !!priorities[e.postNum])
    } else if (priorityFilter === 'unmarked') {
      result = result.filter(e => !priorities[e.postNum])
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(e =>
        e.judul.toLowerCase().includes(q) ||
        (e.penyelenggara || '').toLowerCase().includes(q) ||
        e.wa.some(w => (w.name || '').toLowerCase().includes(q) || w.number.includes(q)) ||
        e.ig.some(h => h.toLowerCase().includes(q))
      )
    }
    return result
  }, [search, yearFilter, priorityFilter, priorities])

  const priorityCount = useMemo(() => Object.values(priorities).filter(Boolean).length, [priorities])

  return (
    <div className="flex-1 flex flex-col bg-[#0b141a] overflow-hidden">
      {/* Filter bar */}
      <div className="shrink-0 bg-[#111b21] border-b border-[#222d34] px-4 py-3 space-y-2">
        <div className="flex items-center gap-2">
          <div className="text-lg font-bold text-[#e9edef]">🎭 Info Teater Jogja — Event Recap</div>
        </div>
        <div className="flex items-center gap-2">
          <input type="text" placeholder="🔍 Cari nama event, penyelenggara, kontak..." value={search} onChange={e => setSearch(e.target.value)}
            className="flex-1 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none placeholder:text-[#667781]" />
          <select value={yearFilter} onChange={e => setYearFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none border-none cursor-pointer min-w-[110px]">
            <option value="all">📅 Semua Tahun</option>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <select value={priorityFilter} onChange={e => setPriorityFilter(e.target.value as typeof priorityFilter)}
            className="px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none border-none cursor-pointer min-w-[160px]">
            <option value="all">🚩 Semua Prioritas</option>
            <option value="priority">✅ Prioritas ({priorityCount})</option>
            <option value="unmarked">⬜ Belum Ditandai</option>
          </select>
          {(search || yearFilter !== 'all' || priorityFilter !== 'all') && (
            <button onClick={() => { setSearch(''); setYearFilter('all'); setPriorityFilter('all') }}
              className="px-2.5 py-1 rounded text-[10px] text-[#f15c6d] hover:bg-[#2a3942] transition-colors shrink-0">
              ✕ Clear
            </button>
          )}
          <span className="text-[#667781] text-[11px] shrink-0">{filtered.length} of {TEATHER_EVENTS.length} events</span>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-sm text-left table-fixed">
          <thead className="sticky top-0 z-10 bg-[#111b21] border-b border-[#222d34]">
            <tr className="text-[11px] text-[#8696a0] uppercase font-semibold tracking-wider">
              <th className="px-3 py-3 w-[27%]">Nama Event</th>
              <th className="px-3 py-3 w-[6%]">Tahun</th>
              <th className="px-3 py-3 w-[19%]">Kontak WA</th>
              <th className="px-3 py-3 w-[14%]">Akun IG</th>
              <th className="px-3 py-3 w-[14%]">Link Postingan</th>
              <th className="px-3 py-3 w-[10%]">Prioritas</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(ev => {
              const isPriority = !!priorities[ev.postNum]
              return (
                <tr key={ev.postNum} className={`border-b border-[#222d34] hover:bg-[#1e2a30] transition-colors ${isPriority ? 'bg-[#00a884]/[0.06]' : ''}`}>
                  <td className="px-3 py-3">
                    <div className="text-[#e9edef] text-[13px] font-medium">{ev.judul}</div>
                    {ev.penyelenggara && <div className="text-[10px] text-[#667781]">{ev.penyelenggara}</div>}
                  </td>
                  <td className="px-3 py-3 text-[#8696a0] text-[12px]">{ev.tahun}</td>
                  <td className="px-3 py-3">
                    {ev.wa.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {ev.wa.map((w, i) => (
                          <button key={i}
                            onClick={() => openContactChat({ phone: w.number, name: w.name, eventTitle: ev.judul, organizer: ev.penyelenggara })}
                            title="Buka chat dengan kontak ini di tab baru"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#1f2c33] border border-[#00a884]/40 text-[#00a884] text-[11px] font-medium hover:bg-[#00a884] hover:text-white transition-colors"
                          >
                            💬 {w.name ? `${w.name} · ` : ''}{w.number}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[#667781] text-[11px]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {ev.ig.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {ev.ig.map((handle, i) => (
                          <a key={i}
                            href={`https://instagram.com/${handle}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#1f2c33] border border-[#374248] text-[#e9edef] text-[11px] font-medium hover:border-[#00a884] hover:text-[#00a884] transition-colors"
                          >
                            📷 @{handle}
                          </a>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[#667781] text-[11px]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {ev.postUrl ? (
                      <a
                        href={ev.postUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#1f2c33] border border-[#374248] text-[#e9edef] text-[11px] font-medium hover:border-[#00a884] hover:text-[#00a884] transition-colors"
                      >
                        🔗 Post #{ev.postNum.split(',')[0].trim()}
                      </a>
                    ) : (
                      <span className="text-[#667781] text-[11px]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isPriority}
                        onChange={() => togglePriority(ev.postNum)}
                        className="w-4 h-4 rounded accent-[#00a884] cursor-pointer"
                      />
                      <span className={`text-[11px] font-medium ${isPriority ? 'text-[#00a884]' : 'text-[#667781]'}`}>
                        {isPriority ? 'Prioritas' : '—'}
                      </span>
                    </label>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {filtered.length === 0 && (
          <div className="flex items-center justify-center h-64 text-[#667781] text-sm">No events match your filters.</div>
        )}
      </div>
    </div>
  )
}
