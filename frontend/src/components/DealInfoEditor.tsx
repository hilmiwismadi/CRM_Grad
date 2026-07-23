import { useState } from 'react'
import type { Lead } from '../types'
import { api } from '../api'
import { DEAL_SECTIONS, parseDealInfo, serializeDealInfo, type DealInfoText } from '../dealInfo'

// The 10-section Deal Info editor (shared by the sales-report modal and the Kanban modal).
export default function DealInfoEditor({ lead, onSaved }: { lead: Lead; onSaved?: (updated: Lead) => void }) {
  const [text, setText] = useState<DealInfoText>(() => parseDealInfo(lead.deal_info))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  async function handleSave() {
    setSaving(true)
    try {
      const updated = await api.updateLead(lead.id, { deal_info: serializeDealInfo(text) })
      onSaved?.(updated)
      setSaved(true); setTimeout(() => setSaved(false), 1500)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {DEAL_SECTIONS.map(s => (
          <div key={s.key} className={s.key === 'bottleneck' ? 'col-span-2' : ''}>
            <label className="text-xs text-[#8696a0] font-semibold block mb-1">{s.label}</label>
            <textarea
              value={text[s.key] || ''}
              onChange={e => setText(prev => ({ ...prev, [s.key]: e.target.value }))}
              placeholder={s.placeholder}
              rows={2}
              className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 text-sm resize-y border border-[#222d34] placeholder:text-[#4a5a63]" />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between mt-2">
        <span className="text-[10px] text-[#667781]">💡 One bullet per line.</span>
        <button onClick={handleSave} disabled={saving}
          className="px-4 py-1.5 bg-[#00a884] text-white rounded-lg text-xs font-semibold hover:bg-[#06cf9c] disabled:opacity-50">
          {saving ? 'Saving…' : saved ? '✓ Saved' : 'Save Deal Info'}
        </button>
      </div>
    </div>
  )
}
