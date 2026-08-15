import { useState } from 'react'
import type { Lead } from '../types'
import { STAGE_EMOJI } from '../types'
import { api } from '../api'
import { fmtConvTime } from '../lib/time'

interface Props {
  tab: string
  onTabChange: (tab: string) => void
  search: string
  onSearchChange: (s: string) => void
  leads: Lead[]
  selectedId: number | undefined
  hasMore: boolean
  onLoadMore: () => void
  onSelect: (lead: Lead) => void
  loading?: boolean
}

const TABS = [
  { key: 'all', label: 'ALL' },
  { key: 'unread', label: 'UNREAD' },
  { key: 'todo', label: 'TO DO' },
  { key: 'follow_up', label: 'FOLLOW UP' },
  { key: 'next_year', label: 'NEXT YEAR' },
  { key: 'ghosted', label: 'GHOSTED' },
]

function ContextMenu({ lead, onClose, x, y, onStatusChange }: {
  lead: Lead; onClose: () => void; x: number; y: number;
  onStatusChange: (id: number, stage: string) => void;
}) {
  const options: { label: string; stage: string }[] = [
    { label: 'To Do', stage: 'TODO' },
    { label: 'Follow Up', stage: 'FOLLOW_UP' },
    { label: 'Next Year', stage: 'NEXT_YEAR' },
    { label: 'Ghosted', stage: 'GHOSTED' },
  ]
  // Keep the menu inside the viewport — it opens at the tap point, which on a
  // narrow screen is often close enough to an edge to clip it.
  const MENU_W = 170, MENU_H = 200
  const left = Math.max(8, Math.min(x, window.innerWidth - MENU_W - 8))
  const top = Math.max(8, Math.min(y, window.innerHeight - MENU_H - 8))

  return (
    <div className="fixed z-50 bg-[#233138] border border-[#374248] rounded-lg py-1 shadow-xl min-w-[160px]" style={{ left, top }}>
      <div className="px-3 py-1.5 text-[11px] text-[#667781] uppercase font-semibold">{lead.event_title?.slice(0, 20)}</div>
      <div className="border-t border-[#374248]" />
      {options.map(o => (
        <button key={o.stage} onClick={() => { onStatusChange(lead.id, o.stage); onClose() }}
          className="w-full text-left px-3 py-2 text-xs text-[#e9edef] hover:bg-[#2a3942] transition-colors">
          {o.label}
        </button>
      ))}
    </div>
  )
}

export default function ConversationList({ tab, onTabChange, search, onSearchChange, leads, selectedId, hasMore, onLoadMore, onSelect, loading }: Props) {
  const [menu, setMenu] = useState<{ lead: Lead; x: number; y: number } | null>(null)

  return (
    <>
      <div className="p-2">
        <input type="text" placeholder="🔍 Search event, phone..." value={search} onChange={e => onSearchChange(e.target.value)}
          className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none placeholder:text-[#667781]" />
      </div>

      <div className="flex gap-1 px-2 pb-2 border-b border-[#222d34] overflow-x-auto">
        {TABS.map(t => (
          <button key={t.key} onClick={() => onTabChange(t.key)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all whitespace-nowrap ${tab === t.key ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:bg-[#2a3942]'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto">
        {(!leads || leads.length === 0) && (
          <div className="p-5 text-center text-[#667781] text-sm">{loading ? 'Loading...' : 'No leads found.'}</div>
        )}

        {leads && leads.map(lead => {
          const unread = (lead as any).unread || 0
          const lastChat = (lead as any).last_chat
          const isActive = lead.id === selectedId

          return (
            <div key={lead.id} onClick={() => onSelect(lead)} onContextMenu={e => { e.preventDefault(); setMenu({ lead, x: e.clientX, y: e.clientY }) }}
              className={`flex items-start gap-3 px-3 py-3 cursor-pointer border-b border-[#111b21] transition-colors duration-150 ${isActive ? 'bg-[#2a3942]' : unread > 0 ? 'bg-[#0a332c]' : 'hover:bg-[#2a3942]'}`}>
              <div className={`w-11 h-11 rounded-full flex items-center justify-center text-lg shrink-0 ${lead.pipeline_stage === 'DEAL' ? 'bg-green-900/30' : lead.pipeline_stage === 'GHOSTED' ? 'bg-gray-700/30' : lead.pipeline_stage === 'REJECTED' || lead.pipeline_stage === 'NEXT_YEAR' ? 'bg-red-900/20' : lead.pipeline_stage === 'TODO' || lead.pipeline_stage === 'FOLLOW_UP' ? 'bg-blue-900/20' : 'bg-amber-900/20'}`}>
                {STAGE_EMOJI[lead.pipeline_stage] || '📌'}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-baseline gap-1">
                  <span className={`text-[15px] truncate min-w-0 ${unread > 0 ? 'text-[#e9edef] font-semibold' : 'text-[#e9edef]'}`}>{lead.event_title || 'Untitled'}</span>
                  <span className="text-[11px] text-[#667781] shrink-0 ml-1">{lastChat ? fmtConvTime(lastChat.timestamp) : fmtConvTime(lead.last_contact || lead.created_at)}</span>
                </div>
                <div className="text-[11px] text-[#8696a0] mt-0.5">📱 {lead.current_phone || '—'}</div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className={`text-xs truncate min-w-0 ${lastChat && !lastChat.is_outgoing ? 'text-[#00a884]' : 'text-[#8696a0]'}`}>
                    {lastChat ? `${!lastChat.is_outgoing ? '← ' : ''}${lastChat.message.slice(0, 50)}${lastChat.message.length > 50 ? '...' : ''}` : 'Belum ada chat'}
                  </span>
                  {unread > 0 && <span className="bg-[#00a884] text-white text-[10px] font-bold min-w-[18px] h-[18px] rounded-full flex items-center justify-center px-1 shrink-0">{unread}</span>}
                </div>
                <span className={`inline-block mt-1 px-1.5 py-px rounded text-[9px] font-semibold uppercase ${lead.pipeline_stage === 'DEAL' ? 'bg-green-900/30 text-green-400' : lead.pipeline_stage === 'GHOSTED' ? 'bg-gray-700/30 text-gray-400' : lead.pipeline_stage === 'REJECTED' || lead.pipeline_stage === 'NEXT_YEAR' ? 'bg-red-900/30 text-red-400' : lead.pipeline_stage === 'TODO' || lead.pipeline_stage === 'FOLLOW_UP' ? 'bg-blue-900/20 text-blue-400' : 'bg-amber-900/20 text-amber-400'}`}>{lead.pipeline_stage.replace(/_/g, ' ')}</span>
              </div>
            </div>
          )
        })}

        {hasMore && (
          <button onClick={onLoadMore} className="w-full py-3 text-center text-sm text-[#00a884] hover:bg-[#2a3942] transition-colors font-medium">
            Load more leads...
          </button>
        )}
      </div>

      {menu && <ContextMenu lead={menu.lead} x={menu.x} y={menu.y} onClose={() => setMenu(null)} onStatusChange={async (id, stage) => { await api.updateLead(id, { pipeline_stage: stage } as Partial<Lead>); setMenu(null) }} />}
    </>
  )
}
