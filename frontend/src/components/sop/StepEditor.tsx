import { useState } from 'react'
import type { SopStep } from '../../types'
import { api } from '../../api'
import RichTextEditor from '../RichTextEditor'

interface Props {
  articleId: number
  steps: SopStep[]
  onChanged: () => void
  depth?: number
}

// Recursive step-tree editor (title + rich description + add sub-step + reorder + delete).
// Mutations hit the API directly and report back via onChanged(), which re-fetches the
// whole article from the server — simpler than hand-rolled optimistic tree surgery, and
// edits here aren't frequent enough for that to matter.
export default function StepEditor({ articleId, steps, onChanged, depth = 0 }: Props) {
  const [addingUnderTop, setAddingUnderTop] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)

  const handleAddStep = async (parentId: number | null) => {
    if (!newTitle.trim()) return
    await api.sop.createStep(articleId, { parent_id: parentId, title: newTitle.trim() })
    setNewTitle('')
    setAddingUnderTop(false)
    onChanged()
  }

  const handleDelete = async (stepId: number) => {
    if (!confirm('Delete this step and all its sub-steps?')) return
    setBusyId(stepId)
    await api.sop.deleteStep(stepId)
    setBusyId(null)
    onChanged()
  }

  const handleMove = async (step: SopStep, dir: -1 | 1) => {
    const idx = steps.findIndex(s => s.id === step.id)
    const target = steps[idx + dir]
    if (!target) return
    await Promise.all([
      api.sop.updateStep(step.id, { order_index: target.order_index }),
      api.sop.updateStep(target.id, { order_index: step.order_index }),
    ])
    onChanged()
  }

  // Shift a step out of / into nesting. Outdent: promote one level up, inserted right
  // after its former parent. Indent: demote under its immediately preceding sibling.
  const handleOutdent = async (step: SopStep) => {
    await api.sop.outdentStep(step.id)
    onChanged()
  }
  const handleIndent = async (step: SopStep) => {
    await api.sop.indentStep(step.id)
    onChanged()
  }

  return (
    <div className={depth > 0 ? 'pl-5 border-l border-[#222d34] mt-3 space-y-3' : 'space-y-3'}>
      {steps.map((step, i) => (
        <div key={step.id} className="bg-[#111b21] border border-[#222d34] rounded-lg p-3">
          <div className="flex items-start gap-2">
            <div className="flex gap-0.5 mt-1 shrink-0">
              <div className="flex flex-col gap-0.5">
                <button disabled={i === 0} onClick={() => handleMove(step, -1)} title="Move up"
                  className="w-5 h-5 text-[10px] rounded text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] disabled:opacity-20 disabled:hover:bg-transparent">▲</button>
                <button disabled={i === steps.length - 1} onClick={() => handleMove(step, 1)} title="Move down"
                  className="w-5 h-5 text-[10px] rounded text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] disabled:opacity-20 disabled:hover:bg-transparent">▼</button>
              </div>
              <div className="flex flex-col gap-0.5">
                <button disabled={depth === 0} onClick={() => handleOutdent(step)} title="Shift out (promote one level, become a step in its own right)"
                  className="w-5 h-5 text-[10px] rounded text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] disabled:opacity-20 disabled:hover:bg-transparent">◀</button>
                <button disabled={i === 0} onClick={() => handleIndent(step)} title="Shift in (become a sub-step of the step above)"
                  className="w-5 h-5 text-[10px] rounded text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] disabled:opacity-20 disabled:hover:bg-transparent">▶</button>
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center gap-2">
                <StepTitleField step={step} onSaved={onChanged} />
                <button onClick={() => handleDelete(step.id)} disabled={busyId === step.id} title="Delete step"
                  className="text-[#f15c6d] hover:text-red-400 text-xs font-semibold px-2 py-1 rounded hover:bg-[#2a3942] shrink-0 disabled:opacity-50">
                  {busyId === step.id ? '…' : '🗑'}
                </button>
              </div>

              <StepDescriptionField step={step} onSaved={onChanged} />

              {step.children.length > 0 && (
                <StepEditor articleId={articleId} steps={step.children} onChanged={onChanged} depth={depth + 1} />
              )}

              <AddSubStepControl onAdd={title => api.sop.createStep(articleId, { parent_id: step.id, title }).then(onChanged)} />
            </div>
          </div>
        </div>
      ))}

      {depth === 0 && (
        addingUnderTop ? (
          <div className="flex items-center gap-2">
            <input autoFocus value={newTitle} onChange={e => setNewTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddStep(null)}
              placeholder="Step title..."
              className="flex-1 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none border border-[#374248] focus:border-[#00a884]" />
            <button onClick={() => handleAddStep(null)} className="text-sm text-[#00a884] font-semibold px-3">Add</button>
            <button onClick={() => { setAddingUnderTop(false); setNewTitle('') }} className="text-sm text-[#8696a0] px-3">Cancel</button>
          </div>
        ) : (
          <button onClick={() => { setAddingUnderTop(true); setNewTitle('') }}
            className="px-3 py-2 rounded-lg bg-[#202c33] text-[#00a884] text-xs font-semibold hover:bg-[#2a3942] border border-[#374248] transition-all">
            ➕ Add Step
          </button>
        )
      )}
    </div>
  )
}

function AddSubStepControl({ onAdd }: { onAdd: (title: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    if (!title.trim()) return
    setSaving(true)
    await onAdd(title.trim())
    setSaving(false)
    setTitle('')
    setOpen(false)
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-[11px] text-[#00a884] hover:underline font-semibold mt-1">
        + Add sub-step
      </button>
    )
  }

  return (
    <div className="flex items-center gap-2 mt-2">
      <input autoFocus value={title} onChange={e => setTitle(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && submit()}
        placeholder="Sub-step title..."
        className="flex-1 px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none border border-[#374248] focus:border-[#00a884]" />
      <button onClick={submit} disabled={saving} className="text-xs text-[#00a884] font-semibold px-2 disabled:opacity-50">Add</button>
      <button onClick={() => { setOpen(false); setTitle('') }} className="text-xs text-[#8696a0] px-2">Cancel</button>
    </div>
  )
}

function StepTitleField({ step, onSaved }: { step: SopStep; onSaved: () => void }) {
  const [value, setValue] = useState(step.title)
  const commit = async () => {
    if (value.trim() && value !== step.title) {
      await api.sop.updateStep(step.id, { title: value.trim() })
      onSaved()
    } else {
      setValue(step.title)
    }
  }
  return (
    <input value={value} onChange={e => setValue(e.target.value)} onBlur={commit}
      className="flex-1 min-w-0 px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-sm font-semibold outline-none border border-transparent focus:border-[#00a884] transition-colors" />
  )
}

function StepDescriptionField({ step, onSaved }: { step: SopStep; onSaved: () => void }) {
  const [value, setValue] = useState(step.description_html || '')
  const [dirty, setDirty] = useState(false)

  const commit = async () => {
    if (!dirty) return
    await api.sop.updateStep(step.id, { description_html: value })
    setDirty(false)
    onSaved()
  }

  return (
    <div onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) commit() }}>
      <RichTextEditor
        value={value}
        onChange={html => { setValue(html); setDirty(true) }}
        placeholder="Description... (text, image, or video)"
        onUploadMedia={async file => (await api.sop.uploadMedia(file)).url}
      />
    </div>
  )
}
