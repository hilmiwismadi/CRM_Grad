import { useEffect, useRef, useState } from 'react'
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
  const [mdOpen, setMdOpen] = useState(false)
  const [mdText, setMdText] = useState('')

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

  // Builds a collapsible markdown card. NOT using native <details>/<summary> — that
  // relies on the browser's built-in toggle-on-click-of-summary behavior, which does NOT
  // reliably fire inside a contentEditable region (contentEditable's own click/caret
  // handling can swallow it first). Instead the header's onclick does the toggle itself
  // via plain style manipulation, which works identically whether this renders inside the
  // editor's contentEditable or in StepViewer's plain (non-editable) view.
  // Built via DOM APIs (not string concatenation) so the markdown text is safely escaped
  // by the browser itself — no manual HTML-escaping to get wrong.
  // No color styling here on purpose: StepViewer forces `color: inherit !important` on
  // every descendant (to defeat pasted-content black text, see the black-text bug fix),
  // which would just override any inline text color I set here anyway.
  const buildMarkdownCard = (text: string): HTMLDivElement => {
    const card = document.createElement('div')
    card.style.cssText = 'margin:8px 0;border:1px solid #374248;border-radius:8px;overflow:hidden;background:#161f25'

    const header = document.createElement('div')
    header.style.cssText = 'cursor:pointer;padding:8px 12px;font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px;user-select:none'
    header.setAttribute('onclick',
      "var b=this.nextElementSibling;" +
      "var open=b.style.display!=='none';" +
      "b.style.display=open?'none':'block';" +
      "this.querySelector('.sop-md-arrow').textContent=open?'▸':'▾'"
    )

    const arrow = document.createElement('span')
    arrow.className = 'sop-md-arrow'
    arrow.textContent = '▸'
    header.appendChild(arrow)
    header.append(' 📝 Markdown')

    const copyLink = document.createElement('a')
    copyLink.href = '#'
    copyLink.textContent = '📋 Copy'
    copyLink.style.cssText = 'margin-left:auto;font-size:10px;text-decoration:none'
    // Inline handler (not a React handler) — this HTML gets serialized into description_html
    // and re-rendered later via dangerouslySetInnerHTML in StepViewer; only inline
    // attribute-based handlers survive that round-trip, <script> tags would not.
    copyLink.setAttribute('onclick',
      "event.preventDefault();event.stopPropagation();" +
      "navigator.clipboard.writeText(this.closest('div').nextElementSibling.querySelector('pre').textContent);" +
      "this.textContent='✓ Copied';setTimeout(()=>{this.textContent='📋 Copy'},1500)"
    )
    header.appendChild(copyLink)

    const body = document.createElement('div')
    body.style.display = 'none'
    const pre = document.createElement('pre')
    pre.style.cssText = 'margin:0;padding:10px 12px;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.5;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#0d1418;border-top:1px solid #374248'
    pre.textContent = text
    body.appendChild(pre)

    card.appendChild(header)
    card.appendChild(body)
    return card
  }

  // Appends at the END of the step's description — not at wherever the cursor happens
  // to be — so the card always lands below the rest of the step's content.
  const insertMarkdown = () => {
    if (!mdText.trim() || !editorRef.current) return
    editorRef.current.appendChild(buildMarkdownCard(mdText))
    emitChange()
    setMdText('')
    setMdOpen(false)
    // Move focus back into the editor BEFORE the markdown panel (incl. this Insert
    // button, which just received focus from the click) unmounts. Otherwise the browser
    // blurs the about-to-be-removed button with relatedTarget=null, which StepEditor's
    // wrapper misreads as "focus left the field entirely" and can commit a stale value —
    // silently dropping the card that was just inserted (see the "MD not shown after
    // save" bug report in Context/9.SOPinternalnFAQ.md's history).
    editorRef.current.focus()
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
        <span className="w-px h-4 bg-[#374248] mx-1" />
        <button
          type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={() => setMdOpen(o => !o)}
          title="Insert a collapsible markdown card (with a copy button)"
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors"
        >
          📝 Add Markdown
        </button>
      </div>
      {mdOpen && (
        <div className="p-2 border-b border-[#374248] bg-[#1a262c] space-y-2">
          <textarea
            autoFocus
            value={mdText}
            onChange={e => setMdText(e.target.value)}
            placeholder="Paste or type markdown..."
            rows={5}
            className="w-full px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs font-mono outline-none border border-[#374248] focus:border-[#00a884] resize-y"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onMouseDown={e => e.preventDefault()}
              onClick={() => { setMdOpen(false); setMdText(''); editorRef.current?.focus() }}
              className="text-xs text-[#8696a0] px-2">Cancel</button>
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={insertMarkdown} disabled={!mdText.trim()}
              className="text-xs text-[#00a884] font-semibold px-2 disabled:opacity-50">Insert</button>
          </div>
        </div>
      )}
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
