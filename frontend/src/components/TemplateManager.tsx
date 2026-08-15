import { useState, useEffect, useRef } from 'react'
import type { Template } from '../types'
import { api } from '../api'

const CATEGORIES = [
  { key: 'first_contact', label: 'First Contact', emoji: '🟡' },
  { key: 'contact_hunt', label: 'Contact Hunt', emoji: '🟠' },
  { key: 'main_contact', label: 'Main Contact', emoji: '🟢' },
  { key: 'negotiation', label: 'Negotiation', emoji: '🟣' },
]

export default function TemplateManager() {
  const [templates, setTemplates] = useState<Template[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<number | null>(null)
  const [uploading, setUploading] = useState<number | null>(null)
  const [editMessage, setEditMessage] = useState<Record<number, string>>({})
  const [editContext, setEditContext] = useState<Record<number, string>>({})
  const [toast, setToast] = useState('')
  const fileRefs = useRef<Record<number, HTMLInputElement | null>>({})

  useEffect(() => {
    api.listTemplates().then(data => {
      setTemplates(data)
      const msgs: Record<number, string> = {}
      const ctxs: Record<number, string> = {}
      for (const t of data) {
        msgs[t.id] = t.message
        ctxs[t.id] = t.llm_context || ''
      }
      setEditMessage(msgs)
      setEditContext(ctxs)
    }).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const [addOpen, setAddOpen] = useState(false)
  const [addName, setAddName] = useState('')
  const [addCategory, setAddCategory] = useState('first_contact')
  const [addMessage, setAddMessage] = useState('')
  const [addContext, setAddContext] = useState('')
  const [creating, setCreating] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2500)
  }

  const handleUploadPdf = async (tpl: Template, file: File) => {
    setUploading(tpl.id)
    try {
      const updated = await api.uploadTemplatePdf(tpl.id, file)
      setTemplates(prev => prev.map(t => t.id === tpl.id ? updated : t))
      showToast(`📎 PDF attached to "${tpl.name}"`)
    } catch {
      showToast('❌ Failed to upload PDF')
    }
    setUploading(null)
  }

  const handleRemovePdf = async (tpl: Template) => {
    try {
      const updated = await api.removeTemplatePdf(tpl.id)
      setTemplates(prev => prev.map(t => t.id === tpl.id ? updated : t))
      showToast(`🗑️ PDF removed from "${tpl.name}"`)
    } catch {
      showToast('❌ Failed to remove PDF')
    }
  }

  const handleSave = async (tpl: Template) => {
    setSaving(tpl.id)
    try {
      const updated = await api.updateTemplate(tpl.id, {
        message: editMessage[tpl.id] ?? tpl.message,
        llm_context: editContext[tpl.id] ?? tpl.llm_context,
      })
      setTemplates(prev => prev.map(t => t.id === tpl.id ? updated : t))
      showToast(`✅ "${tpl.name}" saved`)
    } catch {
      showToast('❌ Failed to save')
    }
    setSaving(null)
  }

  const handleCreate = async () => {
    if (!addName.trim()) return
    setCreating(true)
    try {
      const tpl = await api.createTemplate({
        name: addName.trim(),
        category: addCategory,
        message: addMessage,
        llm_context: addContext || undefined,
      })
      setTemplates(prev => [...prev, tpl])
      setEditMessage(prev => ({ ...prev, [tpl.id]: tpl.message }))
      setEditContext(prev => ({ ...prev, [tpl.id]: tpl.llm_context || '' }))
      setAddOpen(false)
      setAddName('')
      setAddMessage('')
      setAddContext('')
      showToast(`✅ "${tpl.name}" created`)
    } catch {
      showToast('❌ Failed to create template')
    }
    setCreating(false)
  }

  const grouped = CATEGORIES.map(cat => ({
    ...cat,
    items: templates.filter(t => t.category === cat.key),
  }))

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0b141a] text-[#667781] text-sm">
        Loading templates...
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-[#0b141a]">
      {/* Toast notification */}
      {toast && (
        <div className="fixed top-3 right-3 left-3 sm:left-auto z-50 bg-[#233138] border border-[#374248] rounded-lg px-4 py-2 shadow-xl text-sm text-[#e9edef]">
          {toast}
        </div>
      )}

      <div className="max-w-5xl mx-auto p-3 sm:p-6 space-y-8">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl font-bold text-[#e9edef]">📝 Chat Templates</h1>
            <p className="text-xs text-[#667781] mt-1">
              Edit template messages used in the Composer. Changes apply immediately after saving.
            </p>
          </div>
          <button onClick={() => setAddOpen(true)}
            className="px-4 py-2 rounded-lg bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c] transition-all shadow-sm flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            ➕ Add Template
          </button>
        </div>

        {grouped.map(group => (
          <section key={group.key}>
            <h2 className="text-sm font-semibold text-[#e9edef] uppercase tracking-wider mb-3 flex items-center gap-2">
              <span>{group.emoji}</span>
              {group.label}
              <span className="text-[#667781] text-[10px] font-normal">({group.items.length})</span>
            </h2>

            {group.items.length === 0 && (
              <div className="text-xs text-[#667781] italic px-2">No templates in this category.</div>
            )}

            <div className="space-y-3">
              {group.items.map(tpl => (
                <div key={tpl.id} className="bg-[#111b21] border border-[#222d34] rounded-xl p-3 sm:p-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="text-sm font-semibold text-[#e9edef]">{tpl.name}</span>
                      {tpl.variables && (
                        <span className="text-[10px] text-[#8696a0] bg-[#202c33] px-2 py-0.5 rounded">
                          variables: {tpl.variables}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {editMessage[tpl.id] !== tpl.message || editContext[tpl.id] !== (tpl.llm_context || '') ? (
                        <span className="text-[10px] text-[#dfa100] font-semibold">⏺ Modified</span>
                      ) : null}
                      <button onClick={() => handleSave(tpl)}
                        disabled={saving === tpl.id}
                        className="px-3 py-1.5 rounded-lg bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c] disabled:opacity-50 transition-all">
                        {saving === tpl.id ? 'Saving...' : '💾 Save'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div>
                      <label className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold block mb-1">Message</label>
                      <textarea
                        value={editMessage[tpl.id] ?? ''}
                        onChange={e => setEditMessage(prev => ({ ...prev, [tpl.id]: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none resize-y min-h-[56px] placeholder:text-[#667781] border border-transparent focus:border-[#00a884] transition-colors font-mono"
                        placeholder="Template message..."
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold block mb-1">LLM Context (instructions for AI)</label>
                      <textarea
                        value={editContext[tpl.id] ?? ''}
                        onChange={e => setEditContext(prev => ({ ...prev, [tpl.id]: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-xs outline-none resize-y min-h-[40px] placeholder:text-[#667781] border border-transparent focus:border-[#00a884] transition-colors"
                        placeholder="LLM context / instructions..."
                      />
                    </div>

                    {/* PDF Attachment */}
                    <div className="pt-1">
                      <label className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold block mb-1">📎 PDF Attachment</label>
                      <div className="flex items-center gap-2 flex-wrap">
                        {tpl.pdf_path ? (
                          <div className="flex items-center gap-2 bg-[#202c33] rounded-lg px-3 py-1.5 text-xs">
                            <span className="text-[#00a884]">📄</span>
                            <a href={tpl.pdf_path} target="_blank" rel="noopener noreferrer"
                              className="text-[#e9edef] hover:text-[#00a884] underline truncate max-w-[200px]">
                              {tpl.pdf_path.split('/').pop()}
                            </a>
                            <button onClick={() => handleRemovePdf(tpl)}
                              className="text-[#f15c6d] hover:text-red-400 ml-1 font-bold">
                              ✕
                            </button>
                          </div>
                        ) : (
                          <span className="text-[#667781] text-xs">No PDF attached</span>
                        )}
                        <input type="file" accept=".pdf"
                          ref={el => { fileRefs.current[tpl.id] = el }}
                          onChange={e => { const f = e.target.files?.[0]; if (f) handleUploadPdf(tpl, f); e.target.value = '' }}
                          className="hidden" />
                        <button onClick={() => fileRefs.current[tpl.id]?.click()} disabled={uploading === tpl.id}
                          className="px-3 py-1.5 rounded-lg bg-[#202c33] text-[#00a884] text-xs font-semibold hover:bg-[#2a3942] disabled:opacity-50 transition-all border border-[#374248]">
                          {uploading === tpl.id ? 'Uploading...' : '📤 Upload PDF'}
                        </button>
                      </div>
                      <p className="text-[10px] text-[#667781] mt-1">
                        PDF will be available as an attachment option when sending this template from Chat.
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Add Template Modal */}
      {addOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setAddOpen(false)} />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-[#111b21] border border-[#222d34] rounded-xl shadow-2xl w-full max-w-lg p-4 sm:p-6 max-h-[88dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h2 className="text-base font-bold text-[#e9edef] mb-4">➕ Add New Template</h2>

              <div className="space-y-3">
                <div>
                  <label className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold block mb-1">Name *</label>
                  <input type="text" value={addName} onChange={e => setAddName(e.target.value)}
                    placeholder="e.g. 2C: Follow Up Pitch"
                    className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none placeholder:text-[#667781] border border-transparent focus:border-[#00a884] transition-colors" />
                </div>

                <div>
                  <label className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold block mb-1">Category</label>
                  <select value={addCategory} onChange={e => setAddCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none border-none cursor-pointer">
                    {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.emoji} {c.label}</option>)}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold block mb-1">Message</label>
                  <textarea value={addMessage} onChange={e => setAddMessage(e.target.value)}
                    placeholder="Template message with {variables}..."
                    rows={3}
                    className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none resize-none placeholder:text-[#667781] border border-transparent focus:border-[#00a884] transition-colors font-mono" />
                </div>

                <div>
                  <label className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold block mb-1">LLM Context</label>
                  <textarea value={addContext} onChange={e => setAddContext(e.target.value)}
                    placeholder="Instructions for AI when generating replies..."
                    rows={2}
                    className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-xs outline-none resize-none placeholder:text-[#667781] border border-transparent focus:border-[#00a884] transition-colors" />
                </div>
              </div>

              <div className="flex justify-end gap-2 mt-5">
                <button onClick={() => setAddOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[#202c33] text-[#8696a0] text-xs font-semibold hover:bg-[#2a3942] hover:text-[#e9edef] transition-all">
                  Cancel
                </button>
                <button onClick={handleCreate} disabled={!addName.trim() || creating}
                  className="px-5 py-2 rounded-lg bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c] disabled:opacity-50 transition-all">
                  {creating ? 'Creating...' : '✅ Create Template'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
