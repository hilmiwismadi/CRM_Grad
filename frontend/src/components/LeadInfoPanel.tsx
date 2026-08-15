import { useState } from 'react'
import type { Lead, ContactNode } from '../types'
import { PIPELINE_STAGES, STAGE_EMOJI } from '../types'
import { api } from '../api'
import InteractionLogger from './InteractionLogger'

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

  const activeContact = contacts.find(c => c.phone === lead.current_phone)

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
    <div className="border-t border-[#222d34] bg-[#111b21] shrink-0 max-h-[55dvh] lg:max-h-[40vh] flex flex-col">
      <button
        onClick={() => setOpen(!open)}
        className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-[#8696a0] hover:bg-[#202c33] transition-colors shrink-0"
      >
        <span>{open ? '▼' : '▶'}</span>
        📋 Lead Info & Contact Chain
      </button>

      {open && (
        <div className="px-3 sm:px-4 pb-4 pb-safe space-y-3 overflow-y-auto">  {/* rest stays same */}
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
          <InteractionLogger
            leadId={lead.id}
            activeContactId={activeContact?.id ?? null}
            activeLabel={activeContact ? `→ ${lead.current_name || lead.current_phone}` : undefined}
            onStageAdvance={(s) => onLeadUpdate({ pipeline_stage: s as Lead['pipeline_stage'] })}
          />

          {/* Edit fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
              <div key={node.id} className={`text-sm ${node.parent_id ? 'ml-3 sm:ml-6' : ''} ${isActive ? 'bg-[#0a332c] -mx-2 px-2 py-1 rounded' : ''}`}>
                <div className="text-[#e9edef] flex items-center gap-2 flex-wrap">
                  <span className="min-w-0 break-words">{isActive ? '▶' : '└─'} 📱 <strong>{node.name || node.phone}</strong></span>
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
