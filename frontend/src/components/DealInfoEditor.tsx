import { useState } from 'react'
import type { Lead } from '../types'
import { api } from '../api'
import { DEAL_SECTIONS, parseDealInfo, serializeDealInfo, type DealInfoText } from '../dealInfo'

// The 10-section Deal Info editor (shared by the sales-report modal and the Kanban modal).
// showLeadInfo renders the read-only Lead Info block (Organizer, Phone, … Instagram) on top.
export default function DealInfoEditor({ lead, showLeadInfo = false, onSaved }: {
  lead: Lead; showLeadInfo?: boolean; onSaved?: (updated: Lead) => void
}) {
  const [text, setText] = useState<DealInfoText>(() => parseDealInfo(lead.deal_info))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const infoRows: { label: string; value: string | null; ig?: boolean }[] = [
    { label: 'Organizer', value: lead.event_organizer },
    { label: 'Phone', value: lead.current_phone },
    { label: 'Contact', value: lead.current_name },
    { label: 'Location', value: lead.location },
    { label: 'Timeline', value: lead.timeline_str },
    { label: 'Stage', value: lead.pipeline_stage?.replace(/_/g, ' ') || null },
    { label: 'Instagram', value: lead.ig_link, ig: true },
  ]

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
      {showLeadInfo && (
        <div className="mb-3 bg-[#161f25] border border-[#222d34] rounded-lg p-3">
          <div className="text-[11px] uppercase tracking-wide text-[#8696a0] font-semibold mb-2">Lead Info</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            {infoRows.map(row => (
              <div key={row.label} className="flex gap-2">
                <span className="text-[#8696a0] w-20 shrink-0">{row.label}</span>
                {row.ig ? (
                  row.value
                    ? <a href={row.value} target="_blank" rel="noreferrer" className="text-[#53bdeb] hover:underline break-all">{row.value}</a>
                    : <span className="text-[#667781]">—</span>
                ) : (
                  <span className="text-[#e9edef] break-words">{row.value || <span className="text-[#667781]">—</span>}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {DEAL_SECTIONS.map(s => (
          <div key={s.key} className={s.key === 'bottleneck' ? 'sm:col-span-2' : ''}>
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
      <div className="flex items-center justify-between gap-2 flex-wrap mt-2">
        <span className="text-[10px] text-[#667781]">💡 One bullet per line.</span>
        <button onClick={handleSave} disabled={saving}
          className="px-4 py-1.5 bg-[#00a884] text-white rounded-lg text-xs font-semibold hover:bg-[#06cf9c] disabled:opacity-50">
          {saving ? 'Saving…' : saved ? '✓ Saved' : 'Save Deal Info'}
        </button>
      </div>
    </div>
  )
}
