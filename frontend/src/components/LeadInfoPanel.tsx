import { useState, useEffect } from 'react'
import type { Lead, ContactNode, LeadState } from '../types'
import { PIPELINE_STAGES, STAGE_EMOJI } from '../types'
import { SOP_CONDITIONS, SOP_TAGS, TAG_LABEL, type SopCondition } from '../sopTags'
import { api } from '../api'

interface Props {
  lead: Lead
  contacts: ContactNode[]
  onStageChange: (s: string) => void
  onLeadUpdate: (data: Partial<Lead>) => void
  onContactAdded: () => void
  onSwitchContact?: (node: ContactNode) => void
}

export default function LeadInfoPanel({ lead, contacts, onStageChange, onLeadUpdate, onContactAdded, onSwitchContact }: Props) {
  const [open, setOpen] = useState(false)

  const [phone, setPhone] = useState(lead.current_phone || '')
  const [name, setName] = useState(lead.current_name || '')
  const [notes, setNotes] = useState(lead.notes || '')

  const [ccPhone, setCcPhone] = useState('')
  const [ccName, setCcName] = useState('')
  const [ccRole, setCcRole] = useState('')
  const [ccYear, setCcYear] = useState(2026)
  const [ccFirst, setCcFirst] = useState(false)

  // ── SOP interaction logger ──
  const [states, setStates] = useState<LeadState[]>([])
  const [condition, setCondition] = useState<SopCondition>('reply_standard')
  const [pendingTag, setPendingTag] = useState<string | null>(null)  // tag awaiting a datetime
  const [dt, setDt] = useState('')
  const [logNote, setLogNote] = useState('')
  const [logBusy, setLogBusy] = useState(false)

  useEffect(() => {
    let alive = true
    api.listLeadStates(lead.id).then(s => { if (alive) setStates(s) }).catch(() => {})
    setPendingTag(null); setDt(''); setLogNote('')
    return () => { alive = false }
  }, [lead.id])

  const activeContactId = contacts.find(c => c.phone === lead.current_phone)?.id ?? null

  async function commitState(tag: string, fu?: string, gmeet?: string) {
    setLogBusy(true)
    try {
      const res = await api.addLeadState(lead.id, {
        condition, tag,
        contact_node_id: activeContactId,
        fu_datetime: fu || null,
        gmeet_datetime: gmeet || null,
        note: logNote || null,
      })
      setStates(prev => [res.state, ...prev])
      if (res.advanced_stage) onLeadUpdate({ pipeline_stage: res.advanced_stage as Lead['pipeline_stage'] })
      setPendingTag(null); setDt(''); setLogNote('')
    } finally {
      setLogBusy(false)
    }
  }

  function onTagClick(tag: string) {
    const def = SOP_TAGS.find(t => t.code === tag)!
    if (def.action === 'set_fu' || def.action === 'set_gmeet') {
      setPendingTag(tag); setDt('')
    } else {
      commitState(tag)
    }
  }

  async function removeState(id: number) {
    await api.removeLeadState(id)
    setStates(prev => prev.filter(s => s.id !== id))
  }

  const handleSave = async () => {
    await api.updateLead(lead.id, {
      current_phone: phone,
      current_name: name,
      notes,
    })
    onLeadUpdate({ current_phone: phone, current_name: name, notes })
  }

  const handleAddContact = async () => {
    if (!ccPhone) return
    await api.addContactNode(lead.id, {
      phone: ccPhone, name: ccName || undefined,
      role: ccRole || undefined, year: ccYear, is_first_hand: ccFirst,
    } as Partial<ContactNode>)
    setCcPhone(''); setCcName(''); setCcRole(''); setCcFirst(false)
    onContactAdded()
  }

  return (
    <div className="border-t border-[#222d34] bg-[#111b21] shrink-0 max-h-[40vh] flex flex-col">
      <button
        onClick={() => setOpen(!open)}
        className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-[#8696a0] hover:bg-[#202c33] transition-colors shrink-0"
      >
        <span>{open ? '▼' : '▶'}</span>
        📋 Lead Info & Contact Chain
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 overflow-y-auto">  {/* rest stays same */}
          {/* Stage */}
          <div>
            <label className="text-[11px] text-[#667781]">Pipeline Stage</label>
            <select
              value={lead.pipeline_stage}
              onChange={e => onStageChange(e.target.value)}
              className="w-full px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-sm outline-none"
            >
              {PIPELINE_STAGES.map(s => (
                <option key={s} value={s}>{STAGE_EMOJI[s]} {s.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </div>

          {/* SOP Interaction Logger */}
          <div className="border border-[#222d34] rounded-lg p-3 bg-[#0b141a]">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-[#e9edef]">🗂️ Log Interaction</div>
              <div className="text-[10px] text-[#667781]">
                {activeContactId ? `→ ${lead.current_name || lead.current_phone}` : 'no active contact'}
              </div>
            </div>

            {/* current stacked states */}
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

            {/* condition selector */}
            <div className="flex gap-1 mb-2">
              {SOP_CONDITIONS.map(c => (
                <button key={c.code} onClick={() => { setCondition(c.code); setPendingTag(null) }}
                  className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${condition === c.code ? 'bg-[#2a3942] text-[#e9edef]' : 'text-[#8696a0] hover:bg-[#202c33]'}`}>
                  {c.icon} {c.label}
                </button>
              ))}
            </div>

            {/* tag chips for the selected condition */}
            <div className="flex flex-wrap gap-1.5">
              {SOP_TAGS.filter(t => t.condition === condition).map(t => (
                <button key={t.code} disabled={logBusy} onClick={() => onTagClick(t.code)}
                  className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors disabled:opacity-50 ${pendingTag === t.code ? 'bg-[#00a884] text-white border-[#00a884]' : 'bg-[#202c33] text-[#d1d7db] border-[#3e4a52] hover:border-[#00a884]'}`}>
                  + {t.label}{t.action === 'set_fu' ? ' ⏰' : t.action === 'set_gmeet' ? ' 📅' : t.action === 'add_contact' ? ' 👤' : ''}
                </button>
              ))}
            </div>

            {/* datetime prompt for fu/gmeet tags */}
            {pendingTag && (
              <div className="mt-2 flex items-center gap-2">
                <span className="text-[10px] text-[#8696a0]">
                  {SOP_TAGS.find(t => t.code === pendingTag)?.action === 'set_gmeet' ? 'GMeet date/time:' : 'FU date/time:'}
                </span>
                <input type="datetime-local" value={dt} onChange={e => setDt(e.target.value)}
                  className="px-2 py-1 rounded bg-[#202c33] text-[#e9edef] text-[11px] outline-none" />
                <button disabled={!dt || logBusy}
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

          {/* Edit fields */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] text-[#667781]">Event Title</label>
              <input value={lead.event_title} disabled className="w-full px-2 py-1.5 rounded bg-[#0b141a] text-[#667781] text-sm" />
            </div>
            <div>
              <label className="text-[11px] text-[#667781]">Organizer</label>
              <input value={lead.event_organizer} disabled className="w-full px-2 py-1.5 rounded bg-[#0b141a] text-[#667781] text-sm" />
            </div>
            <div>
              <label className="text-[11px] text-[#667781]">Location</label>
              <input value={lead.location || ''} disabled className="w-full px-2 py-1.5 rounded bg-[#0b141a] text-[#667781] text-sm" />
            </div>
            <div>
              <label className="text-[11px] text-[#667781]">Phone</label>
              <input value={phone} onChange={e => setPhone(e.target.value)} className="w-full px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-sm outline-none" />
            </div>
            <div>
              <label className="text-[11px] text-[#667781]">Name</label>
              <input value={name} onChange={e => setName(e.target.value)} className="w-full px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-sm outline-none" />
            </div>
            <div>
              <label className="text-[11px] text-[#667781]">Timeline</label>
              <input value={lead.timeline_str || ''} disabled className="w-full px-2 py-1.5 rounded bg-[#0b141a] text-[#667781] text-sm" />
            </div>
          </div>

          <div>
            <label className="text-[11px] text-[#667781]">Notes</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              className="w-full px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-sm outline-none resize-none" />
          </div>

          <button onClick={handleSave}
            className="px-4 py-1.5 rounded bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c]">
            💾 Save Changes
          </button>

          {/* Contact Chain */}
          <div className="border-t border-[#222d34] pt-3 mt-3">
            <div className="text-sm font-medium text-[#e9edef] mb-2">📞 Contact Chain</div>
            {contacts.length === 0 && <div className="text-xs text-[#667781]">Empty.</div>}

            {contacts.map(node => {
              const isActive = node.phone === lead.current_phone
              return (
              <div key={node.id} className={`text-sm ${node.parent_id ? 'ml-6' : ''} ${isActive ? 'bg-[#0a332c] -mx-2 px-2 py-1 rounded' : ''}`}>
                <div className="text-[#e9edef] flex items-center gap-2">
                  <span>{isActive ? '▶' : '└─'} 📱 <strong>{node.name || node.phone}</strong></span>
                  {node.role && <span className="text-[#8696a0]"> ({node.role})</span>}
                  {node.year && <span className="text-[#667781]"> [{node.year}]</span>}
                  {node.is_first_hand && <span className="text-green-400 font-semibold"> 1st Hand</span>}
                  {isActive && <span className="text-[10px] text-[#00a884]">[active]</span>}
                  {!isActive && (
                    <button
                      onClick={() => onSwitchContact?.(node)}
                      className="ml-auto px-2 py-0.5 rounded text-[10px] bg-[#202c33] text-[#00a884] hover:bg-[#2a3942] transition-colors shrink-0"
                    >
                      ➔ Chat
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-[#667781] ml-6">{node.phone}</div>
              </div>
            )})}

            {/* Add form */}
            <div className="mt-3 bg-[#0b141a] p-3 rounded-lg space-y-2">
              <div className="text-xs font-medium text-[#8696a0]">Add contact:</div>
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Phone *" value={ccPhone} onChange={e => setCcPhone(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none" />
                <input placeholder="Name" value={ccName} onChange={e => setCcName(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none" />
                <select value={ccRole} onChange={e => setCcRole(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none">
                  <option value="">Role</option>
                  <option value="panitia_lalu">panitia_lalu</option>
                  <option value="ketua_now">ketua_now</option>
                  <option value="divisi_sponsor">divisi_sponsor</option>
                  <option value="koordinator_acara">koordinator_acara</option>
                  <option value="lainnya">lainnya</option>
                </select>
                <input type="number" value={ccYear} onChange={e => setCcYear(Number(e.target.value))} min={2020} max={2030}
                  className="px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none" />
              </div>
              <label className="flex items-center gap-2 text-xs text-[#8696a0]">
                <input type="checkbox" checked={ccFirst} onChange={e => setCcFirst(e.target.checked)} />
                Is 1st Hand Contact?
              </label>
              <button onClick={handleAddContact}
                className="px-3 py-1 rounded bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c]">
                ➕ Add to Chain
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
