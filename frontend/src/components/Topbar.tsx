import { useState } from 'react'
import type { User } from '../types'

interface Props {
  waReady: boolean
  waCount: number
  totalLeads: number
  page: string
  onPageChange: (page: string) => void
  user?: User | null
  onLogout?: () => void
}

const NAV = [
  { key: 'chat', label: '💬 Chat' },
  { key: 'table', label: '📋 Leads Table' },
  { key: 'templates', label: '📝 Templates' },
  { key: 'sales', label: '📊 Sales Report' },
  { key: 'teather', label: '🎭 Teather' },
]

export default function Topbar({ waReady, waCount, totalLeads, page, onPageChange, user, onLogout }: Props) {
  // On mobile the nav + status collapse behind a hamburger; on lg they sit inline.
  const [menuOpen, setMenuOpen] = useState(false)

  const navButton = (key: string, label: string, extra = '') => (
    <button key={key} onClick={() => { onPageChange(key); setMenuOpen(false) }}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${extra} ${page === key ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942]'}`}>
      {label}
    </button>
  )

  return (
    <div className="relative shrink-0">
      <div className="h-14 flex items-center gap-2 px-3 sm:px-4 bg-[#111b21] border-b border-[#222d34]">
        <div className="text-base sm:text-lg font-bold text-[#e9edef] flex items-center gap-2 shrink-0">
          📊 <span className="truncate">Roetix CRM</span>
        </div>

        {/* Desktop nav */}
        <div className="ml-8 hidden lg:flex items-center gap-1">
          {NAV.map(n => navButton(n.key, n.label))}
        </div>

        {/* Desktop status */}
        <div className="ml-auto hidden lg:flex items-center gap-3 text-xs">
          {/* Real navigation (not a SPA tab) — /sop is a separate standalone route, see Root.tsx */}
          <a href="/sop" className="text-[#8696a0] hover:text-[#e9edef] transition-colors">📚 SOP</a>
          <span className="text-[#667781]">|</span>
          <span className="text-[#8696a0]">WA</span>
          <span className={`w-2 h-2 rounded-full ${waReady ? 'bg-[#00a884]' : 'bg-[#f15c6d]'}`} />
          <span className="text-[#e9edef]">
            {waReady ? `Connected (${waCount})` : 'Disconnected'}
          </span>
          <span className="text-[#667781]">|</span>
          <span className="text-[#8696a0]">{totalLeads} Leads</span>
          {user && (
            <>
              <span className="text-[#667781]">|</span>
              <span className="text-[#e9edef]" title={user.role}>
                {user.role === 'manager' ? '👑' : '🧑‍💼'} {user.display_name}
              </span>
              <button onClick={onLogout}
                className="px-2 py-1 rounded text-[11px] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors">
                Logout
              </button>
            </>
          )}
        </div>

        {/* Mobile: current page + WA dot + hamburger */}
        <div className="ml-auto flex lg:hidden items-center gap-2">
          <span className={`w-2 h-2 rounded-full shrink-0 ${waReady ? 'bg-[#00a884]' : 'bg-[#f15c6d]'}`}
            title={waReady ? `WhatsApp connected (${waCount})` : 'WhatsApp disconnected'} />
          <button onClick={() => setMenuOpen(o => !o)} aria-label="Menu" aria-expanded={menuOpen}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-[#e9edef] hover:bg-[#2a3942] transition-colors">
            <span className="text-lg leading-none">{menuOpen ? '✕' : '☰'}</span>
          </button>
        </div>
      </div>

      {/* Mobile dropdown */}
      {menuOpen && (
        <>
          <div className="fixed inset-0 top-14 z-30 bg-black/50 lg:hidden" onClick={() => setMenuOpen(false)} />
          <div className="absolute left-0 right-0 top-14 z-40 bg-[#111b21] border-b border-[#222d34] shadow-xl p-3 lg:hidden">
            <div className="flex flex-col gap-1">
              {NAV.map(n => navButton(n.key, n.label, 'text-left w-full py-2.5'))}
              <a href="/sop" className="text-left w-full py-2.5 px-3 rounded-lg text-xs font-semibold text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-all">
                📚 Internal SOP
              </a>
            </div>
            <div className="mt-3 pt-3 border-t border-[#222d34] flex items-center flex-wrap gap-x-3 gap-y-1 text-xs">
              <span className="text-[#8696a0]">WA</span>
              <span className={`w-2 h-2 rounded-full ${waReady ? 'bg-[#00a884]' : 'bg-[#f15c6d]'}`} />
              <span className="text-[#e9edef]">{waReady ? `Connected (${waCount})` : 'Disconnected'}</span>
              <span className="text-[#667781]">·</span>
              <span className="text-[#8696a0]">{totalLeads} Leads</span>
            </div>
            {user && (
              <div className="mt-2 flex items-center justify-between text-xs">
                <span className="text-[#e9edef]" title={user.role}>
                  {user.role === 'manager' ? '👑' : '🧑‍💼'} {user.display_name}
                </span>
                <button onClick={() => { setMenuOpen(false); onLogout?.() }}
                  className="px-3 py-1.5 rounded text-[11px] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors border border-[#222d34]">
                  Logout
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
