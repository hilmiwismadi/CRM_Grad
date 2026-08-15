import { useState, useEffect } from 'react'
import type { LeadState } from '../types'
import { SOP_CONDITIONS, SOP_TAGS, TAG_LABEL, type SopCondition } from '../sopTags'
import { api } from '../api'

// Reusable SOP interaction logger — used in the chat LeadInfoPanel and the
// sales-report daily kanban. Fetches its own states; reports stage advances up.
export default function InteractionLogger({
  leadId, activeContactId = null, activeLabel, atDate, onStageAdvance, onChanged,
}: {
  leadId: number
  activeContactId?: number | null
  activeLabel?: string
  atDate?: string          // back-date the interaction to this day (weekly recap)
  onStageAdvance?: (stage: string) => void
  onChanged?: () => void
}) {
  const [states, setStates] = useState<LeadState[]>([])
  const [condition, setCondition] = useState<SopCondition>('reply_standard')
  const [pendingTag, setPendingTag] = useState<string | null>(null)
  const [dt, setDt] = useState('')
  const [logNote, setLogNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    api.listLeadStates(leadId).then(s => { if (alive) setStates(s) }).catch(() => {})
    setPendingTag(null); setDt(''); setLogNote('')
    return () => { alive = false }
  }, [leadId])

  async function commitState(tag: string, fu?: string, gmeet?: string) {
    setBusy(true)
    try {
      const res = await api.addLeadState(leadId, {
        condition, tag,
        contact_node_id: activeContactId,
        fu_datetime: fu || null, gmeet_datetime: gmeet || null,
        note: logNote || null,
        at_date: atDate || null,
      })
      setStates(prev => prev.some(s => s.id === res.state.id)
        ? prev.map(s => s.id === res.state.id ? res.state : s)   // tag already present -> refresh, no dup
        : [res.state, ...prev])
      if (res.advanced_stage) onStageAdvance?.(res.advanced_stage)
      setPendingTag(null); setDt(''); setLogNote('')
      onChanged?.()
    } finally {
      setBusy(false)
    }
  }

  function onTagClick(tag: string) {
    const def = SOP_TAGS.find(t => t.code === tag)!
    if (def.action === 'set_fu' || def.action === 'set_gmeet') { setPendingTag(tag); setDt('') }
    else commitState(tag)
  }

  async function removeState(id: number) {
    await api.removeLeadState(id)
    setStates(prev => prev.filter(s => s.id !== id))
    onChanged?.()
  }

  return (
    <div className="border border-[#222d34] rounded-lg p-2 sm:p-3 bg-[#0b141a]">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-semibold text-[#e9edef]">🗂️ Log Interaction</div>
        <div className="text-[10px] text-[#667781]">{activeLabel || (activeContactId ? '' : 'no active contact')}</div>
      </div>

      {states.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {states.map(s => (
            <span key={s.id} className="inline-flex items-center gap-1 text-[10px] bg-[#00a884]/15 text-[#00a884] border border-[#00a884]/30 rounded-full px-2 py-0.5">
              {TAG_LABEL[s.tag] || s.tag}
              {s.fu_datetime && <span className="text-[#8696a0]">· FU {s.fu_datetime.replace('T', ' ')}</span>}
              {s.gmeet_datetime && <span className="text-[#8696a0]">· 📅 {s.gmeet_datetime.replace('T', ' ')}</span>}
              <button onClick={() => removeState(s.id)} className="text-[#8696a0] hover:text-red-400 ml-0.5">✕</button>
            </span>
          ))}
        </div>
      )}

      <div className="flex gap-1 mb-2 flex-wrap">
        {SOP_CONDITIONS.map(c => (
          <button key={c.code} onClick={() => { setCondition(c.code); setPendingTag(null) }}
            className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${condition === c.code ? 'bg-[#2a3942] text-[#e9edef]' : 'text-[#8696a0] hover:bg-[#202c33]'}`}>
            {c.icon} {c.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SOP_TAGS.filter(t => t.condition === condition).map(t => (
          <button key={t.code} disabled={busy} onClick={() => onTagClick(t.code)}
            className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors disabled:opacity-50 ${pendingTag === t.code ? 'bg-[#00a884] text-white border-[#00a884]' : 'bg-[#202c33] text-[#d1d7db] border-[#3e4a52] hover:border-[#00a884]'}`}>
            + {t.label}{t.action === 'set_fu' ? ' ⏰' : t.action === 'set_gmeet' ? ' 📅' : t.action === 'add_contact' ? ' 👤' : ''}
          </button>
        ))}
      </div>

      {pendingTag && (
        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <span className="text-[10px] text-[#8696a0]">
            {SOP_TAGS.find(t => t.code === pendingTag)?.action === 'set_gmeet' ? 'GMeet date/time:' : 'FU date/time:'}
          </span>
          <input type="datetime-local" value={dt} onChange={e => setDt(e.target.value)}
            className="px-2 py-1 rounded bg-[#202c33] text-[#e9edef] text-[11px] outline-none" />
          <button disabled={!dt || busy}
            onClick={() => {
              const isG = SOP_TAGS.find(t => t.code === pendingTag)?.action === 'set_gmeet'
              commitState(pendingTag!, isG ? undefined : dt, isG ? dt : undefined)
            }}
            className="px-2 py-1 rounded bg-[#00a884] text-white text-[11px] font-semibold hover:bg-[#06cf9c] disabled:opacity-50">Add</button>
          <button onClick={() => { setPendingTag(null); setDt('') }}
            className="px-2 py-1 text-[11px] text-[#8696a0] hover:text-[#e9edef]">Cancel</button>
        </div>
      )}

      <input value={logNote} onChange={e => setLogNote(e.target.value)} placeholder="optional note for this interaction…"
        className="w-full mt-2 px-2 py-1 rounded bg-[#202c33] text-[#e9edef] text-[11px] outline-none placeholder:text-[#4a5a63]" />
    </div>
  )
}
