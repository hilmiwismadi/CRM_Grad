const URL_RE = /((?:https?:\/\/|www\.)[^\s<>"']+)/gi

// Wraps bare URLs in text nodes with <a> tags — used so a plain-text pasted link
// (e.g. a Google Sheets URL typed on its own line) becomes clickable. Walks the DOM
// rather than regexing the HTML string, so it never touches existing tags/attributes
// and never re-linkifies text that's already inside an <a>. Uses DOM text-node APIs
// (not string concatenation), so no HTML-escaping is needed and no injection risk.
export function linkifyHtml(html: string): string {
  if (!html) return html
  const container = document.createElement('div')
  container.innerHTML = html
  walk(container)
  return container.innerHTML
}

function walk(node: Node) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      linkifyTextNode(child as Text)
    } else if (child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName !== 'A') {
      walk(child)
    }
  }
}

function linkifyTextNode(textNode: Text) {
  const text = textNode.textContent || ''
  URL_RE.lastIndex = 0
  if (!URL_RE.test(text)) return
  URL_RE.lastIndex = 0

  const frag = document.createDocumentFragment()
  let lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = URL_RE.exec(text))) {
    if (m.index > lastIndex) frag.appendChild(document.createTextNode(text.slice(lastIndex, m.index)))
    const url = m[0]
    const a = document.createElement('a')
    a.href = url.startsWith('http') ? url : `https://${url}`
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.textContent = url
    frag.appendChild(a)
    lastIndex = m.index + url.length
  }
  if (lastIndex < text.length) frag.appendChild(document.createTextNode(text.slice(lastIndex)))
  textNode.parentNode?.replaceChild(frag, textNode)
}
