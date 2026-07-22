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

export default function Topbar({ waReady, waCount, totalLeads, page, onPageChange, user, onLogout }: Props) {
  return (
    <div className="h-14 flex items-center px-4 bg-[#111b21] border-b border-[#222d34] shrink-0">
      <div className="text-lg font-bold text-[#e9edef] flex items-center gap-2">
        📊 Roetix CRM
      </div>

      <div className="ml-8 flex items-center gap-1">
        <button onClick={() => onPageChange('chat')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${page === 'chat' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942]'}`}>
          💬 Chat
        </button>
        <button onClick={() => onPageChange('table')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${page === 'table' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942]'}`}>
          📋 Leads Table
        </button>
        <button onClick={() => onPageChange('templates')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${page === 'templates' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942]'}`}>
          📝 Templates
        </button>
        <button onClick={() => onPageChange('sales')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${page === 'sales' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942]'}`}>
          📊 Sales Report
        </button>
      </div>

      <div className="ml-auto flex items-center gap-3 text-xs">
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
    </div>
  )
}
