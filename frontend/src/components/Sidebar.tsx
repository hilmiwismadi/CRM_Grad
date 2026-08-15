import { useState, useEffect, useRef, memo } from 'react'
import type { Lead } from '../types'
import { PIPELINE_STAGES, STAGE_EMOJI, ACTIVE_STAGES } from '../types'
import { api } from '../api'

const AddLeadForm = memo(function AddLeadForm({ onSync, onSelectLead }: { onSync: () => Promise<unknown>; onSelectLead?: (lead: Lead) => void }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [phone, setPhone] = useState('')
  const [organizer, setOrganizer] = useState('')
  const [location, setLocation] = useState('')
  const [adding, setAdding] = useState(false)

  return (
    <div className="mb-4">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 text-sm font-semibold text-[#e9edef] mb-2 hover:text-[#00a884] transition-colors">
        <span className="text-[8px]">{open ? '▼' : '▶'}</span>
        ➕ Add Lead
      </button>
      {open && (
        <div className="pl-4 space-y-2">
          <input type="text" placeholder="Event title *" value={title} onChange={e => setTitle(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none placeholder:text-[#667781]" />
          <input type="text" placeholder="Phone" value={phone} onChange={e => setPhone(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none placeholder:text-[#667781]" />
          <input type="text" placeholder="Organizer" value={organizer} onChange={e => setOrganizer(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none placeholder:text-[#667781]" />
          <input type="text" placeholder="Location" value={location} onChange={e => setLocation(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none placeholder:text-[#667781]" />
          <button onClick={async () => {
            if (!title.trim()) return
            setAdding(true)
            try {
              const created = await api.createLead({ event_title: title.trim(), current_phone: phone.trim() || undefined, event_organizer: organizer.trim() || undefined, location: location.trim() || undefined })
              setTitle(''); setPhone(''); setOrganizer(''); setLocation('')
              onSync()
              if (created && onSelectLead) onSelectLead(created)
            } catch { /* ignore */ }
            setAdding(false)
          }} disabled={!title.trim() || adding}
            className="w-full px-3 py-1.5 rounded bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c] disabled:opacity-50">
            {adding ? 'Adding...' : '➕ Create Lead'}
          </button>
        </div>
      )}
    </div>
  )
})

interface Props {
  leads: Lead[]
  waReady: boolean
  waCount: number
  waState: string
  onSync: () => Promise<unknown>
  total: number
  onWaConnected?: () => void
  onSelectLead?: (lead: Lead) => void
  allLeads?: Lead[]
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onOpenLogs?: () => void
}

export default function Sidebar({ leads, waReady, waCount, waState, onSync, total, onWaConnected, onSelectLead, allLeads, sidebarOpen, onToggleSidebar, onOpenLogs }: Props) {
  const [syncing, setSyncing] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [waOpen, setWaOpen] = useState(false)
  const [pipelineOpen, setPipelineOpen] = useState(true)
  const [findOpen, setFindOpen] = useState(true)
  const [logsOpen, setLogsOpen] = useState(false)
  const [logs, setLogs] = useState<{ services: { name: string; port: number; status: string; detail: string }[]; events: { source: string; message: string; timestamp: string }[] } | null>(null)
  const [syncResult, setSyncResult] = useState('')
  const [qrOpen, setQrOpen] = useState(false)
  const [qrState, setQrState] = useState('idle')
  const [findSearch, setFindSearch] = useState('')
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const qrWindow = useRef<Window | null>(null)
  const findRef = useRef<HTMLDivElement>(null)

  // Close find dropdown on outside click
  useEffect(() => {
    if (!findSearch) return
    const handler = (e: MouseEvent) => {
      if (findRef.current && !findRef.current.contains(e.target as Node)) {
        setFindSearch('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [findSearch])

  const stageCounts: Record<string, number> = {}
  let activeCount = 0
  for (const l of leads) {
    stageCounts[l.pipeline_stage] = (stageCounts[l.pipeline_stage] || 0) + 1
    if (ACTIVE_STAGES.has(l.pipeline_stage)) activeCount++
  }

  // Fetch logs periodically
  useEffect(() => {
    api.getLogs().then(setLogs).catch(() => {})
    const interval = setInterval(() => api.getLogs().then(setLogs).catch(() => {}), 5000)
    return () => clearInterval(interval)
  }, [])

  const handleSync = async () => {
    setSyncing(true)
    try {
      const result = await onSync() as { posts_imported: number; posts_skipped: number; posts_no_phone: number; posts_total: number }
      setSyncResult(`${result.posts_imported} new, ${result.posts_skipped} skip`)
    } catch {
      setSyncResult('Failed')
    }
    setSyncing(false)
  }

  const openQrModal = () => {
    setQrOpen(true)
    setQrState('waiting')
    // Open QR page in a new tab/window for full-screen scan
    const w = window.open('/qr', '_blank', 'width=500,height=600')
    qrWindow.current = w
    // After a moment, assume scanning
    setTimeout(() => setQrState('scanning'), 4000)
  }

  const closeQrModal = () => {
    setQrOpen(false)
    if (pollRef.current) clearInterval(pollRef.current)
    // Close QR window if still open
    if (qrWindow.current && !qrWindow.current.closed) {
      qrWindow.current.close()
    }
  }

  // Poll WA status while QR modal is open
  useEffect(() => {
    if (!qrOpen) return
    pollRef.current = setInterval(async () => {
      try {
        const status = await api.getWaStatus()
        if (status.state === 'ready') {
          setQrState('connected')
          setTimeout(() => {
            closeQrModal()
            onWaConnected?.()
          }, 2000)
          if (pollRef.current) clearInterval(pollRef.current)
        }
      } catch {
        // WA server not reachable yet — keep showing what we have
      }
    }, 3000)
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [qrOpen])

  const Section = ({ title, icon, open, onToggle, children }: {
    title: string; icon: string; open: boolean; onToggle: () => void; children: React.ReactNode
  }) => (
    <div className="mb-4">
      <button onClick={onToggle} className="w-full flex items-center gap-2 text-sm font-semibold text-[#e9edef] mb-2 hover:text-[#00a884] transition-colors">
        <span className="text-[8px]">{open ? '▼' : '▶'}</span>
        {icon} {title}
      </button>
      {open && <div className="pl-4">{children}</div>}
    </div>
  )

  return (
    <>
      {/* Toggle button — edge tab. On mobile it hides while the drawer is open
          (the drawer has its own close button + backdrop). */}
      <button
        onClick={onToggleSidebar}
        className={`fixed top-1/2 -translate-y-1/2 z-30 w-6 h-14 lg:w-5 lg:h-12 rounded-l-lg bg-[#202c33] border border-r-0 border-[#374248] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-all items-center justify-center text-[10px] ${sidebarOpen ? 'right-64 hidden lg:flex' : 'right-0 flex'}`}
        title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
      >
        {sidebarOpen ? '▶' : '◀'}
      </button>

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div className="fixed inset-0 top-14 z-20 bg-black/50 lg:hidden" onClick={onToggleSidebar} />
      )}

      {/* Sidebar panel */}
      <div className={`fixed right-0 top-14 h-[calc(100dvh-3.5rem)] w-[85vw] max-w-xs lg:w-64 bg-[#111b21] border-l border-[#222d34] p-4 overflow-y-auto z-30 lg:z-10 transition-all duration-200 ${sidebarOpen ? 'translate-x-0' : 'translate-x-full opacity-0 pointer-events-none'}`}>
        <div className="flex justify-end lg:hidden -mt-1 mb-2">
          <button onClick={onToggleSidebar} aria-label="Close sidebar"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942]">✕</button>
        </div>

        <Section title="Sync" icon="🔄" open={syncOpen} onToggle={() => setSyncOpen(!syncOpen)}>
          {syncResult && <div className="text-[11px] text-[#8696a0] mb-2">{syncResult}</div>}
          <button onClick={handleSync} disabled={syncing}
            className="w-full px-3 py-2 rounded bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c] disabled:opacity-50">
            {syncing ? 'Syncing...' : '🔁 Sync from Scraper'}
          </button>
        </Section>

        <Section title="WhatsApp" icon="📱" open={waOpen} onToggle={() => setWaOpen(!waOpen)}>
          <div className="flex items-center gap-2 text-xs">
            <span className={`w-2 h-2 rounded-full ${waReady ? 'bg-[#00a884]' : 'bg-[#f15c6d]'}`} />
            <span className={waReady ? 'text-green-400' : 'text-red-400'}>
              {waReady ? `Connected (${waCount})` : waState}
            </span>
          </div>
          {!waReady && (
            <button onClick={openQrModal}
              className="w-full mt-2 px-3 py-2 rounded bg-[#202c33] text-[#00a884] text-xs font-semibold hover:bg-[#2a3942] transition-colors border border-[#374248]">
              📷 Connect to WhatsApp
            </button>
          )}
        </Section>

        {/* Quick Find Lead */}
        <div className="mb-4">
          <button onClick={() => setFindOpen(!findOpen)} className="w-full flex items-center gap-2 text-sm font-semibold text-[#e9edef] mb-2 hover:text-[#00a884] transition-colors">
            <span className="text-[8px]">{findOpen ? '▼' : '▶'}</span>
            🔍 Find Lead
          </button>
          {findOpen && (
            <div className="pl-4 relative" ref={findRef}>
              <input
                type="text"
                placeholder="🔍 Cari dan pilih lead..."
                value={findSearch}
                onChange={e => setFindSearch(e.target.value)}
                onFocus={() => setFindOpen(true)}
                className="w-full px-2.5 py-2 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none border border-[#374248] placeholder:text-[#667781]"
              />
              {findSearch && (
                <div className="absolute left-4 right-4 top-full mt-0.5 bg-[#233138] border border-[#374248] rounded-lg shadow-xl max-h-48 overflow-y-auto z-20">
                  {(allLeads || leads).filter(l => {
                    const s = findSearch.toLowerCase()
                    return (l.event_title || '').toLowerCase().includes(s) ||
                           (l.current_phone || '').includes(s) ||
                           (l.event_organizer || '').toLowerCase().includes(s)
                  }).slice(0, 12).map(l => (
                    <button key={l.id} onClick={() => { onSelectLead?.(l); setFindSearch('') }}
                      className="w-full text-left px-3 py-2 text-xs text-[#e9edef] hover:bg-[#2a3942] transition-colors flex items-center gap-2">
                      <span className="shrink-0">{STAGE_EMOJI[l.pipeline_stage] || '📌'}</span>
                      <span className="truncate">{l.event_title}</span>
                      <span className="text-[#667781] text-[10px] ml-auto shrink-0">{l.current_phone || '—'}</span>
                    </button>
                  ))}
                  {(allLeads || leads).filter(l => {
                    const s = findSearch.toLowerCase()
                    return (l.event_title || '').toLowerCase().includes(s) ||
                           (l.current_phone || '').includes(s)
                  }).length === 0 && (
                    <div className="text-[10px] text-[#667781] text-center py-3">No matches</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Add New Lead */}
        <AddLeadForm onSync={onSync} onSelectLead={onSelectLead} />

        {/* Logs */}
        <Section title="Logs" icon="📋" open={logsOpen} onToggle={() => setLogsOpen(!logsOpen)}>
          <div className="space-y-2">
            {(logs?.services || []).map(svc => (
              <div key={svc.name} className="flex items-center gap-2 text-xs">
                <span className={`w-2 h-2 rounded-full shrink-0 ${
                  svc.status === 'ready' || svc.status === 'running' ? 'bg-[#00a884]' :
                  svc.status === 'initializing' ? 'bg-[#dfa100]' :
                  'bg-[#f15c6d]'
                }`} />
                <div className="min-w-0">
                  <div className="text-[#e9edef] truncate">{svc.name} <span className="text-[#667781]">:{svc.port}</span></div>
                  <div className="text-[10px] text-[#667781] truncate">{svc.detail}</div>
                </div>
              </div>
            ))}
            {logs?.events && logs.events.slice(-3).map((e, i) => (
              <div key={i} className="text-[10px] text-[#667781] leading-relaxed border-t border-[#222d34] pt-1">
                <span className={`font-semibold ${e.source === '[WhatsApp]' ? 'text-[#00a884]' : 'text-[#8696a0]'}`}>{e.source}</span>{' '}
                {e.message}
              </div>
            ))}
            <button onClick={onOpenLogs} className="block text-[10px] text-[#00a884] hover:underline text-center pt-1 w-full">
              View full logs →
            </button>
          </div>
        </Section>

        <Section title="Pipeline" icon="📈" open={pipelineOpen} onToggle={() => setPipelineOpen(!pipelineOpen)}>
          <div className="text-xs text-[#e9edef] mb-2">
            {total} total · {activeCount} active
          </div>
          {PIPELINE_STAGES.map(stage => {
            const count = stageCounts[stage] || 0
            if (count === 0) return null
            return (
              <div key={stage} className="flex justify-between text-xs py-0.5">
                <span className="text-[#8696a0]">{STAGE_EMOJI[stage] || ''} {stage.replace(/_/g, ' ')}</span>
                <span className="text-[#e9edef] font-medium">{count}</span>
              </div>
            )
          })}
        </Section>
      </div>

      {/* QR Code Modal */}
      {qrOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={closeQrModal}>
          <div className="bg-[#111b21] border border-[#374248] rounded-xl shadow-2xl w-full max-w-[460px] max-h-[90dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-3 border-b border-[#222d34]">
              <div className="flex items-center gap-2">
                <span className="text-lg">📱</span>
                <span className="text-sm font-semibold text-[#e9edef]">Connect WhatsApp</span>
              </div>
              <button onClick={closeQrModal} className="text-[#8696a0] hover:text-[#e9edef] text-lg leading-none">&times;</button>
            </div>

            <div className="p-5">
              {qrState === 'waiting' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-center py-4">
                    <div className="animate-spin w-8 h-8 border-2 border-[#00a884] border-t-transparent rounded-full" />
                  </div>
                  <div className="text-center space-y-2">
                    <div className="text-sm text-[#e9edef] font-medium">Opening QR in new tab...</div>
                    <div className="text-xs text-[#8696a0] leading-relaxed">
                      If tab didn't open, run in terminal first:<br />
                      <code className="bg-[#0b141a] px-2 py-0.5 rounded text-[#00a884] text-[11px]">npx tsx start-whatsapp.ts</code>
                    </div>
                    <div className="text-[10px] text-[#667781]">in app-layer directory</div>
                  </div>
                </div>
              )}
              {qrState === 'scanning' && (
                <div className="space-y-4">
                  <div className="text-center text-sm text-[#00a884] font-medium">
                    📱 Scan the QR code in the opened tab
                  </div>
                  <div className="text-center text-[11px] text-[#8696a0] leading-relaxed">
                    WhatsApp → Settings → Linked Devices → Scan QR<br />
                    Scan the code shown in the pop-up window
                  </div>
                  <div className="flex justify-center gap-3 pt-2">
                    <button onClick={() => { const w = window.open('/qr', '_blank', 'width=500,height=600'); qrWindow.current = w }}
                      className="px-4 py-2 rounded bg-[#202c33] text-[#00a884] text-sm font-semibold hover:bg-[#2a3942] transition-colors border border-[#374248]">
                      🔄 Re-open QR Tab
                    </button>
                  </div>
                  <div className="text-center pt-2">
                    <div className="animate-pulse text-[10px] text-[#667781]">Waiting for scan... polling every 3s</div>
                  </div>
                </div>
              )}
              {qrState === 'connected' && (
                <div className="flex flex-col items-center py-10 space-y-4">
                  <div className="w-14 h-14 rounded-full bg-[#00a884]/20 flex items-center justify-center">
                    <span className="text-2xl">✅</span>
                  </div>
                  <div className="text-sm text-[#e9edef] font-medium">WhatsApp Connected!</div>
                  <div className="text-xs text-[#8696a0]">Closing in a moment...</div>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[#222d34] text-[10px] text-[#667781] text-center">
              {qrState === 'scanning' ? 'QR tab auto-closes when connected' : 'Make sure WhatsApp server is running on port 3100'}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
