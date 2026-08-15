import { useState, useEffect } from 'react'

// Multi-select checkbox list for rejection reasons (a lead can have more than
// one). 'Other' reveals a free-text field; its typed text becomes one extra
// reason. Reports the fully-resolved reason list to the parent on every
// change — the parent decides when to persist it (auto vs. an explicit Save).
export default function ReasonPicker({ options, initial, onChange, disabled, autoFocusOther }: {
  options: string[]      // full preset list, including 'Other'
  initial: string[]      // starting reasons — may include a custom value not in options
  onChange: (reasons: string[]) => void
  disabled?: boolean
  autoFocusOther?: boolean
}) {
  const presets = options.filter(o => o !== 'Other')
  const initialCustom = initial.find(r => !presets.includes(r) && r !== 'Other') || ''
  const [checked, setChecked] = useState<Set<string>>(new Set(initial.filter(r => presets.includes(r))))
  const [otherOn, setOtherOn] = useState(initial.includes('Other') || !!initialCustom)
  const [otherText, setOtherText] = useState(initialCustom)

  useEffect(() => {
    const list = [...checked]
    if (otherOn && otherText.trim()) list.push(otherText.trim())
    onChange(list)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, otherOn, otherText])

  function togglePreset(opt: string) {
    if (disabled) return
    setChecked(prev => {
      const next = new Set(prev)
      next.has(opt) ? next.delete(opt) : next.add(opt)
      return next
    })
  }

  return (
    <div>
      <div className="flex flex-col gap-1.5 mb-2">
        {presets.map(opt => (
          <label key={opt} className="flex items-center gap-2 text-sm text-[#d1d7db] cursor-pointer">
            <input type="checkbox" checked={checked.has(opt)} disabled={disabled} onChange={() => togglePreset(opt)}
              className="accent-[#00a884] w-3.5 h-3.5" />
            {opt}
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm text-[#d1d7db] cursor-pointer">
          <input type="checkbox" checked={otherOn} disabled={disabled} onChange={() => setOtherOn(o => !o)}
            className="accent-[#00a884] w-3.5 h-3.5" />
          Other
        </label>
      </div>
      {otherOn && (
        <input autoFocus={autoFocusOther} value={otherText} onChange={e => setOtherText(e.target.value)}
          placeholder="Describe the reason…" disabled={disabled}
          className="w-full px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none disabled:opacity-50" />
      )}
    </div>
  )
}
