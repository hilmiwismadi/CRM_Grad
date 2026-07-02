interface Props {
  waReady: boolean
  waCount: number
  totalLeads: number
}

export default function Topbar({ waReady, waCount, totalLeads }: Props) {
  return (
    <div className="h-14 flex items-center px-4 bg-[#111b21] border-b border-[#222d34] shrink-0">
      <div className="text-lg font-bold text-[#e9edef] flex items-center gap-2">
        📊 Roetix CRM — Chat
      </div>
      <div className="ml-auto flex items-center gap-3 text-xs">
        <span className="text-[#8696a0]">WA</span>
        <span className={`w-2 h-2 rounded-full ${waReady ? 'bg-[#00a884]' : 'bg-[#f15c6d]'}`} />
        <span className="text-[#e9edef]">
          {waReady ? `Connected (${waCount})` : 'Disconnected'}
        </span>
        <span className="text-[#667781]">|</span>
        <span className="text-[#8696a0]">{totalLeads} Leads</span>
      </div>
    </div>
  )
}
