import { useState, useEffect, useRef } from 'react'
import { api } from '../api'

interface LogEvent { source: string; message: string; timestamp: string }

const SOURCE_COLORS: Record<string, string> = {
  '[WhatsApp]': '#00a884',
  '[API]': '#8696a0',
  '[Vite]': '#a78bfa',
}

export default function LogsPage({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'all' | 'WhatsApp' | 'API' | 'Vite'>('all')
  const [events, setEvents] = useState<LogEvent[]>([])
  const [autoScroll, setAutoScroll] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const fetch = () => {
      api.getLogs().then(data => {
        if (data?.events) setEvents(data.events)
      }).catch(() => {})
    }
    fetch()
    const interval = setInterval(fetch, 2000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [events, autoScroll])

  const filtered = tab === 'all' ? events : events.filter(e => e.source === `[${tab}]`)
  const waCount = events.filter(e => e.source === '[WhatsApp]').length
  const apiCount = events.filter(e => e.source === '[API]').length

  return (
    <div className="fixed inset-0 bg-[#0b141a] z-50 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-3 bg-[#111b21] border-b border-[#222d34] shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap min-w-0">
          <span className="text-base sm:text-lg font-semibold text-[#e9edef]">📋 <span className="hidden sm:inline">System </span>Logs</span>
          <div className="flex gap-0.5">
            {['all', 'WhatsApp', 'API'].map(t => (
              <button key={t} onClick={() => setTab(t as typeof tab)}
                className={`px-3 py-1 rounded text-xs font-semibold transition-all ${
                  tab === t ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:bg-[#2a3942]'
                }`}>
                {t.toUpperCase() === 'WHATSAPP' ? 'WA' : t.toUpperCase()}
                {t === 'WhatsApp' && waCount > 0 && <span className="ml-1 text-[10px] opacity-70">({waCount})</span>}
                {t === 'API' && apiCount > 0 && <span className="ml-1 text-[10px] opacity-70">({apiCount})</span>}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[10px] text-[#667781] sm:ml-4">
            <input type="checkbox" checked={autoScroll} onChange={e => setAutoScroll(e.target.checked)} />
            Auto-scroll
          </label>
        </div>
        <button onClick={onClose} aria-label="Close logs" className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] text-lg">✕</button>
      </div>

      {/* Log List */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto font-mono text-xs leading-relaxed p-2 sm:p-3">
        {filtered.length === 0 && (
          <div className="text-[#667781] text-center py-10">No events yet. Start sending/receiving WhatsApp messages.</div>
        )}
        {filtered.map((e, i) => {
          const time = new Date(e.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          const color = SOURCE_COLORS[e.source] || '#667781'
          return (
            <div key={i} className="flex gap-2 py-0.5 border-b border-[#111b21] hover:bg-[#111b21]/50">
              <span className="text-[#667781] shrink-0">{time}</span>
              <span className={`font-semibold shrink-0`} style={{ color }}>{e.source}</span>
              <span className="text-[#8696a0] break-all">{e.message}</span>
            </div>
          )
        })}
      </div>

      {/* Status bar */}
      <div className="px-3 sm:px-4 py-1.5 pb-safe bg-[#111b21] border-t border-[#222d34] text-[10px] text-[#667781] shrink-0 flex justify-between">
        <span>{events.length} events · {filtered.length} shown</span>
        <span>Live · 2s polling</span>
      </div>
    </div>
  )
}
