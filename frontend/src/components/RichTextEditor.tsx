import { useEffect, useRef } from 'react'
import type { ReactNode, ClipboardEvent } from 'react'

interface Props {
  value: string
  onChange: (html: string) => void
  placeholder?: string
  onUploadMedia?: (file: File) => Promise<string>
}

// Minimal rich-text control: bold/italic/bullet+numbered lists only (the full formatting
// requirement — see Context/9.SOPinternalnFAQ.md §8.4/§11 Q3). Uncontrolled contentEditable
// (kept in sync via a ref, not re-rendered from `value` on every keystroke) to avoid the
// classic controlled-contentEditable cursor-jump bug.
export default function RichTextEditor({ value, onChange, placeholder, onUploadMedia }: Props) {
  const editorRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = editorRef.current
    if (el && el.innerHTML !== (value || '') && document.activeElement !== el) {
      el.innerHTML = value || ''
    }
  }, [value])

  const emitChange = () => {
    if (editorRef.current) onChange(editorRef.current.innerHTML)
  }

  const exec = (cmd: string) => {
    editorRef.current?.focus()
    document.execCommand(cmd)
    emitChange()
  }

  const handleUpload = async (file: File) => {
    if (!onUploadMedia || !editorRef.current) return
    try {
      const url = await onUploadMedia(file)
      const isVideo = file.type.startsWith('video/')
      const tag = isVideo
        ? `<video src="${url}" controls style="max-width:100%;border-radius:8px;margin:6px 0"></video>`
        : `<img src="${url}" alt="" style="max-width:100%;border-radius:8px;margin:6px 0" />`
      editorRef.current.focus()
      document.execCommand('insertHTML', false, tag)
      emitChange()
    } catch {
      // upload failed — leave the editor content untouched
    }
  }

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    // A pasted image/video (e.g. a copied screenshot) goes through the same
    // upload flow as the 📎 toolbar button, NOT the browser's default behavior
    // (which would inline it as a giant base64 data: URI into the saved HTML).
    const items = Array.from(e.clipboardData.items || [])
    const mediaItem = items.find(item => item.kind === 'file' && /^(image|video)\//.test(item.type))
    if (mediaItem && onUploadMedia) {
      e.preventDefault()
      const file = mediaItem.getAsFile()
      if (file) handleUpload(file)
      return
    }
    // Pasted text (Google Docs/Sheets, WhatsApp Web, etc.) carries inline color/font
    // styles that break the dark theme (e.g. hardcoded black text). Strip formatting —
    // insert plain text only. See Context/9.SOPinternalnFAQ.md (black-text bug).
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    document.execCommand('insertText', false, text)
    emitChange()
  }

  return (
    <div className="border border-[#374248] rounded-lg overflow-hidden bg-[#202c33]">
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-[#374248] bg-[#1a262c]">
        <ToolbarBtn onClick={() => exec('bold')} label="Bold"><b>B</b></ToolbarBtn>
        <ToolbarBtn onClick={() => exec('italic')} label="Italic"><i>I</i></ToolbarBtn>
        <ToolbarBtn onClick={() => exec('insertUnorderedList')} label="Bullet list">•≡</ToolbarBtn>
        <ToolbarBtn onClick={() => exec('insertOrderedList')} label="Numbered list">1≡</ToolbarBtn>
        {onUploadMedia && (
          <>
            <span className="w-px h-4 bg-[#374248] mx-1" />
            <button
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => fileInputRef.current?.click()}
              title="Upload a photo or video from your computer"
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors"
            >
              📷 Add Photo/Video
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0]
                if (f) handleUpload(f)
                e.target.value = ''
              }}
            />
          </>
        )}
      </div>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={emitChange}
        onPaste={handlePaste}
        data-placeholder={placeholder}
        className="min-h-[80px] px-3 py-2 text-sm text-[#e9edef] outline-none leading-relaxed
          [&_*]:[color:inherit]! [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5
          [&_img]:max-w-full [&_video]:max-w-full
          [&_a]:[color:#53bdeb]! [&_a]:underline
          empty:before:content-[attr(data-placeholder)] empty:before:text-[#667781]"
      />
    </div>
  )
}

function ToolbarBtn({ onClick, label, children }: { onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      // Prevent the toolbar button from stealing focus/selection away from the
      // contentEditable before execCommand runs — execCommand acts on the current selection.
      onMouseDown={e => e.preventDefault()}
      onClick={onClick}
      title={label}
      className="w-7 h-7 flex items-center justify-center rounded text-xs text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors font-semibold"
    >
      {children}
    </button>
  )
}
