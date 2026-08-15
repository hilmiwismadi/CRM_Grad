import type { RefObject } from 'react'
import type { Lead, Chat } from '../types'
import { STAGE_EMOJI } from '../types'
import { fmtTime, fmtDateHeader } from '../lib/time'

interface Props {
  lead: Lead
  chats: Chat[]
  chatRef: RefObject<HTMLDivElement | null>
  onBack?: () => void
}

export default function ChatView({ lead, chats, chatRef, onBack }: Props) {
  let currentDate = ''

  return (
    <>
      <div className="flex items-center gap-2 sm:gap-3 px-2 sm:px-4 py-3 bg-[#111b21] border-b border-[#222d34] shrink-0">
        {/* Back to conversation list — mobile only (desktop shows both panes) */}
        <button onClick={onBack} aria-label="Back to conversations"
          className="lg:hidden w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] text-lg leading-none">
          ‹
        </button>
        <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm bg-amber-900/20 shrink-0">
          {STAGE_EMOJI[lead.pipeline_stage] || '📌'}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-medium text-[#e9edef] truncate">
            {lead.current_name ? `${lead.current_name} · ${lead.event_title}` : lead.event_title}
          </div>
          <div className="text-xs text-[#8696a0] truncate">
            📱 {lead.current_phone || '—'}{lead.current_name ? '' : ` — ${lead.event_organizer || ''}`}
          </div>
        </div>
        <span className="hidden sm:inline text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-amber-900/20 text-amber-400 shrink-0">
          {lead.pipeline_stage.replace(/_/g, ' ')}
        </span>
      </div>

      <div
        ref={chatRef}
        className="flex-1 overflow-y-auto px-3 sm:px-8 py-4 min-h-0"
        style={{ display: 'flex', flexDirection: 'column' }}
      >
        {chats.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-[#667781]">
            <div className="text-3xl mb-2 opacity-50">💬</div>
            <div className="text-sm">Start the conversation below.</div>
          </div>
        )}

        {chats.map(chat => {
          const isSystem = chat.template_id === 'system'
          if (isSystem) {
            return (
              <div key={chat.id} className="flex justify-center my-3">
                <span className="text-[10.5px] text-[#667781] bg-[#182229] px-4 py-1 rounded-full italic">
                  {chat.message}
                </span>
              </div>
            )
          }

          const date = fmtDateHeader(chat.timestamp)
          const showDate = date !== currentDate
          currentDate = date

          const tags: string[] = []
          if (chat.is_llm_generated) tags.push('LLM')
          if (chat.sent_via_wa) tags.push('WA')
          if (chat.template_id) tags.push(chat.template_id)

          return (
            <div key={chat.id} className="w-full">
              {showDate && (
                <div className="flex justify-center my-4">
                  <span className="bg-[#182229] text-[#8696a0] text-[11.5px] px-4 py-1 rounded-md font-medium shadow-sm">
                    {date}
                  </span>
                </div>
              )}

              <div className={`flex ${chat.is_outgoing ? 'justify-end' : 'justify-start'} mb-1`}>
                <div className="max-w-[85%] sm:max-w-[70%]">
                  {(() => {
                    const pdfIdx = chat.message.indexOf('\n\n📎 ')
                    const textPart = pdfIdx >= 0 ? chat.message.slice(0, pdfIdx) : chat.message
                    const pdfPart = pdfIdx >= 0 ? chat.message.slice(pdfIdx + 3) : ''
                    return (
                      <>
                        <div className={`px-3 py-2 rounded-lg text-[14.5px] leading-relaxed whitespace-pre-wrap break-words ${
                          chat.is_outgoing
                            ? 'bg-[#005c4b] text-[#e9edef] rounded-tr-sm'
                            : 'bg-[#202c33] text-[#e9edef] rounded-tl-sm'
                        }`}>
                          {textPart}
                          {pdfPart && (
                            <div className={`mt-2 flex items-center gap-2 p-2 rounded-lg border ${chat.is_outgoing ? 'bg-[#004d3f] border-[#007a63]' : 'bg-[#2a3942] border-[#374248]'}`}>
                              <span className="text-base">📄</span>
                              <span className="text-[12px] font-medium truncate flex-1">{pdfPart.replace('📎 ', '')}</span>
                              <a href={`/uploads/${pdfPart.replace('📎 ', '')}`} target="_blank" rel="noopener noreferrer"
                                className="text-[10px] text-[#00a884] hover:underline shrink-0 font-semibold">
                                OPEN
                              </a>
                            </div>
                          )}
                        </div>
                        <div className={`flex items-center gap-1 mt-0.5 ${chat.is_outgoing ? 'justify-end' : 'justify-start'} px-0.5`}>
                          {tags.length > 0 && (
                            <span className="flex gap-0.5 mr-1">
                              {tags.map(t => (
                                <span key={t} className="text-[8.5px] bg-white/10 px-1 rounded text-[#8696a0]">{t}</span>
                              ))}
                            </span>
                          )}
                          <span className="text-[9.5px] text-[#667781]">{fmtTime(chat.timestamp)}</span>
                        </div>
                      </>
                    )
                  })()}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
