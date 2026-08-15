import { useState, useMemo } from 'react'
import type { Lead, Template } from '../types'
import { api } from '../api'

interface Props {
  lead: Lead
  templates: Template[]
  onSend: (message: string, isLlm: boolean, templateId?: string, pdfUrl?: string) => void
  onDraft: (message: string, isLlm: boolean, templateId?: string) => void
}

export default function Composer({ lead, templates, onSend, onDraft }: Props) {
  const categories = useMemo(() =>
    [...new Set(templates.map(t => t.category))].sort(),
    [templates]
  )

  const [category, setCategory] = useState(categories[0] || '')
  const [selectedTpl, setSelectedTpl] = useState<Template | null>(null)
  const [message, setMessage] = useState('')
  const [generating, setGenerating] = useState(false)
  const [sending, setSending] = useState(false)
  const [sendPdf, setSendPdf] = useState(false)

  const catTemplates = useMemo(() =>
    templates.filter(t => t.category === category),
    [templates, category]
  )

  const handleTplSelect = (name: string) => {
    const tpl = catTemplates.find(t => t.name === name) || null
    setSelectedTpl(tpl)
    if (tpl) {
      let msg = tpl.message
      msg = msg.replace('{event_title}', lead.event_title || '')
      msg = msg.replace('{event_year}', extractYear(lead.timeline_str) || lead.location || '')
      msg = msg.replace('{prev_contact_name}', lead.current_name || '')
      msg = msg.replace('{prev_name}', lead.current_name || '')
      setMessage(msg)
    }
    setSendPdf(false)
  }

  const handleGenerate = async () => {
    if (!selectedTpl) return
    setGenerating(true)
    try {
      const chats = await api.listChats(lead.id, lead.current_phone || undefined)
      const result = await api.generateReply(selectedTpl.id, lead.id, chats)
      setMessage(result.reply)
    } catch { /* fallback to template */ }
    setGenerating(false)
  }

  const handleSendClick = async () => {
    if (!message.trim() || !lead.current_phone) return
    setSending(true)
    await onSend(message.trim(), generating, selectedTpl?.name, sendPdf && selectedTpl?.pdf_path ? selectedTpl.pdf_path : undefined)
    setMessage('')
    setSendPdf(false)
    setSending(false)
  }

  if (categories.length === 0) return null

  return (
    <div className="px-2 sm:px-4 py-3 pb-safe bg-[#111b21] border-t border-[#222d34] shrink-0">
      <div className="flex flex-wrap gap-2 items-center mb-2">
        <select value={category} onChange={e => { setCategory(e.target.value); setSelectedTpl(null) }}
          className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-md bg-[#202c33] text-[#e9edef] text-xs outline-none border-none">
          {categories.map(c => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}
        </select>
        <select onChange={e => handleTplSelect(e.target.value)} value={selectedTpl?.name || ''}
          className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-md bg-[#202c33] text-[#e9edef] text-xs outline-none border-none">
          <option value="">-- Pilih Template --</option>
          {catTemplates.map(t => (
            <option key={t.name} value={t.name}>
              {t.name}{t.pdf_path ? ' 📎' : ''}
            </option>
          ))}
        </select>
        <button onClick={handleGenerate} disabled={!selectedTpl || generating}
          className="px-4 py-1.5 rounded-md bg-[#005c4b] text-[#00a884] text-xs font-semibold hover:bg-[#006d5a] disabled:opacity-40 shrink-0">
          {generating ? '...' : '🤖 Generate'}
        </button>
      </div>

      <textarea value={message} onChange={e => setMessage(e.target.value)}
        placeholder="Ketik pesan WhatsApp..."
        rows={2}
        className="w-full px-3 py-2.5 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none resize-none placeholder:text-[#667781]"
      />

      <div className="flex items-center justify-between gap-2 mt-3">
        <div className="flex items-center gap-3 min-w-0">
          {selectedTpl?.pdf_path && (
            <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none">
              <input type="checkbox" checked={sendPdf} onChange={e => setSendPdf(e.target.checked)}
                className="accent-[#00a884] w-3.5 h-3.5" />
              <span className={`${sendPdf ? 'text-[#00a884]' : 'text-[#8696a0]'} font-medium`}>
                📎 Send PDF
              </span>
              <span className="text-[10px] text-[#667781] truncate max-w-[120px]">
                ({selectedTpl.pdf_path.split('/').pop()})
              </span>
            </label>
          )}
        </div>

        <div className="flex gap-2 shrink-0">
          <button onClick={() => { if (message.trim()) onDraft(message.trim(), generating, selectedTpl?.name) }}
            disabled={!message.trim()}
            className="px-3 sm:px-5 py-2 rounded-lg bg-[#202c33] text-[#8696a0] text-sm font-semibold hover:bg-[#2a3942] hover:text-[#e9edef] disabled:opacity-40 transition-all">
            💾 <span className="hidden sm:inline">Draft</span>
          </button>
          <button onClick={handleSendClick} disabled={!message.trim() || !lead.current_phone || sending}
            className="px-4 sm:px-6 py-2 rounded-lg bg-[#00a884] text-white text-sm font-semibold hover:bg-[#06cf9c] disabled:opacity-40 transition-all shadow-sm whitespace-nowrap">
            📤 Send<span className="hidden sm:inline"> via WhatsApp</span>
          </button>
        </div>
      </div>
    </div>
  )
}

function extractYear(s: string | null | undefined): string {
  if (!s) return ''
  const m = s.match(/20\d{2}/)
  return m ? m[0] : ''
}
