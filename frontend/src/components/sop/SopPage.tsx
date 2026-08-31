import { useState, useEffect, useCallback } from 'react'
import type { User, SopFolder, SopArticleSummary, SopArticle } from '../../types'
import { api } from '../../api'
import FolderTree from './FolderTree'
import StepViewer from './StepViewer'
import StepEditor from './StepEditor'

// Internal SOP knowledge base — a standalone route (/sop), NOT one of App.tsx's tabs.
// Reuses the CRM's login (via Root.tsx) but is otherwise a fully separate page/layout,
// per the "routing terpisah dari CRM" requirement (Context/9.SOPinternalnFAQ.md §8.1).
// URL shape is /sop/<folder-slug>(/<article-slug>) — the article segment is optional,
// so a bare /sop/<folder-slug> still just opens the folder's article list.
function pathSegments(): string[] {
  const m = window.location.pathname.match(/^\/sop\/(.+)$/)
  return m ? decodeURIComponent(m[1]).split('/').filter(Boolean) : []
}

export default function SopPage({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [audience, setAudience] = useState<'internal' | 'client'>('internal')
  const [folders, setFolders] = useState<SopFolder[]>([])
  const [selectedFolder, setSelectedFolder] = useState<SopFolder | null>(null)
  const [articles, setArticles] = useState<SopArticleSummary[]>([])
  const [article, setArticle] = useState<SopArticle | null>(null)
  const [editMode, setEditMode] = useState(false)
  const [loading, setLoading] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [addingFolder, setAddingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [pendingArticleSlug, setPendingArticleSlug] = useState<string | null>(null)
  const canManage = user.role === 'manager'

  const loadFolders = useCallback(() => {
    return api.sop.listFolders(audience).then(setFolders).catch(() => {})
  }, [audience])

  // Just reload the list for whichever audience is active — does NOT touch the current
  // selection. Switching audience is handled explicitly by the tab buttons below, and the
  // deep-link resolver (next effect) needs to set audience + selectedFolder together
  // without this effect wiping selectedFolder back to null on the same render pass.
  useEffect(() => {
    setLoading(true)
    loadFolders().finally(() => setLoading(false))
  }, [loadFolders])

  // /sop/<folder-slug>(/<article-slug>) deep link — resolve once on mount, switch to the
  // folder's own audience tab, select it, and (if an article segment is present) queue it
  // to be opened once that folder's article list has loaded (see Context/9.SOPinternalnFAQ.md
  // — "opening folder should have endpoint slug").
  useEffect(() => {
    const [folderSlug, articleSlug] = pathSegments()
    if (!folderSlug) return
    api.sop.getFolderBySlug(folderSlug).then(f => {
      setAudience(f.audience)
      setSelectedFolder(f)
      if (articleSlug) setPendingArticleSlug(articleSlug)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!selectedFolder) { setArticles([]); return }
    api.sop.listArticles(selectedFolder.id).then(list => {
      setArticles(list)
      if (pendingArticleSlug) {
        const match = list.find(a => a.slug === pendingArticleSlug)
        setPendingArticleSlug(null)
        if (match) openArticle(match.id, selectedFolder)
      }
    }).catch(() => {})
    // pendingArticleSlug is read, not depended on — it must only fire once, right after
    // the deep-link's folder resolves, not on every subsequent folder switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFolder])

  const openArticle = (id: number, folder?: SopFolder | null) => {
    api.sop.getArticle(id).then(a => {
      setArticle(a)
      setEditMode(false)
      const f = folder ?? selectedFolder
      if (f) window.history.pushState({}, '', `/sop/${f.slug}/${a.slug}`)
    })
  }

  const refetchArticle = () => {
    if (article) api.sop.getArticle(article.id).then(setArticle)
  }

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return
    const f = await api.sop.createFolder(newFolderName.trim(), audience)
    setNewFolderName('')
    setAddingFolder(false)
    await loadFolders()
    setSelectedFolder(f)
    window.history.pushState({}, '', `/sop/${f.slug}`)
  }

  const handleRenameFolder = async (f: SopFolder) => {
    const name = prompt('Rename folder', f.name)
    if (!name || !name.trim() || name === f.name) return
    await api.sop.updateFolder(f.id, { name: name.trim() })
    loadFolders()
  }

  const handleDeleteFolder = async (f: SopFolder) => {
    if (!confirm(`Delete folder "${f.name}" and everything inside it?`)) return
    await api.sop.deleteFolder(f.id)
    if (selectedFolder?.id === f.id) {
      setSelectedFolder(null)
      setArticle(null)
      window.history.pushState({}, '', '/sop')
    }
    loadFolders()
  }

  const handleCreateArticle = async () => {
    if (!selectedFolder) return
    const title = prompt('Article title')
    if (!title || !title.trim()) return
    const a = await api.sop.createArticle({ folder_id: selectedFolder.id, title: title.trim() })
    setArticles(prev => [...prev, a])
    setArticle(a)
    setEditMode(true)
    window.history.pushState({}, '', `/sop/${selectedFolder.slug}/${a.slug}`)
  }

  const handleDeleteArticle = async () => {
    if (!article || !confirm(`Delete article "${article.title}"?`)) return
    await api.sop.deleteArticle(article.id)
    setArticles(prev => prev.filter(a => a.id !== article.id))
    setArticle(null)
    if (selectedFolder) window.history.pushState({}, '', `/sop/${selectedFolder.slug}`)
  }

  const handleTogglePublish = async () => {
    if (!article) return
    const updated = await api.sop.updateArticle(article.id, { is_published: !article.is_published })
    setArticle(updated)
    setArticles(prev => prev.map(a => a.id === updated.id ? updated : a))
  }

  return (
    <div className="flex flex-col h-dvh overflow-hidden bg-[#0b141a]">
      <div className="h-14 flex items-center gap-3 px-4 bg-[#111b21] border-b border-[#222d34] shrink-0">
        <a href="/" className="text-[#8696a0] hover:text-[#e9edef] text-sm shrink-0">← CRM</a>
        <div className="text-base font-bold text-[#e9edef] flex items-center gap-2 truncate shrink-0">
          📚 <span className="truncate hidden sm:inline">Knowledge Base</span>
        </div>
        <div className="flex items-center gap-1 bg-[#202c33] rounded-lg p-0.5 shrink-0">
          <button onClick={() => { setAudience('internal'); setSelectedFolder(null); setArticle(null); window.history.pushState({}, '', '/sop') }}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${audience === 'internal' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:text-[#e9edef]'}`}>
            Internal SOP
          </button>
          <button onClick={() => { setAudience('client'); setSelectedFolder(null); setArticle(null); window.history.pushState({}, '', '/sop') }}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${audience === 'client' ? 'bg-[#00a884] text-white' : 'text-[#8696a0] hover:text-[#e9edef]'}`}>
            Client FAQ
          </button>
        </div>
        <button onClick={() => setSidebarOpen(o => !o)} className="ml-auto lg:hidden text-[#8696a0] hover:text-[#e9edef] text-sm">
          {sidebarOpen ? '✕' : '☰ Folders'}
        </button>
        <div className="ml-auto hidden lg:flex items-center gap-3 text-xs">
          <span className="text-[#e9edef]" title={user.role}>{user.role === 'manager' ? '👑' : '🧑‍💼'} {user.display_name}</span>
          <button onClick={onLogout} className="px-2 py-1 rounded text-[11px] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942]">Logout</button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Folder sidebar */}
        <div className={`w-64 shrink-0 border-r border-[#222d34] bg-[#111b21] overflow-y-auto p-3 flex-col absolute lg:static z-20 h-[calc(100dvh-3.5rem)] lg:h-auto ${sidebarOpen ? 'flex' : 'hidden lg:flex'}`}>
          <div className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold mb-2">Folders</div>
          {loading ? (
            <div className="text-xs text-[#667781]">Loading...</div>
          ) : folders.length === 0 ? (
            <div className="text-xs text-[#667781] italic mb-2">No SOP folders yet.</div>
          ) : (
            <FolderTree
              folders={folders} selectedId={selectedFolder?.id ?? null}
              onSelect={f => {
                setSelectedFolder(f)
                setArticle(null)
                setSidebarOpen(false)
                window.history.pushState({}, '', `/sop/${f.slug}`)
              }}
              canManage={canManage} onRename={handleRenameFolder} onDelete={handleDeleteFolder}
            />
          )}

          {canManage && (
            addingFolder ? (
              <div className="mt-2 flex items-center gap-1">
                <input autoFocus value={newFolderName} onChange={e => setNewFolderName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleCreateFolder()}
                  placeholder="Folder name..."
                  className="flex-1 min-w-0 px-2 py-1.5 rounded bg-[#202c33] text-[#e9edef] text-xs outline-none border border-[#374248] focus:border-[#00a884]" />
                <button onClick={handleCreateFolder} className="text-[#00a884] text-xs font-semibold shrink-0">✓</button>
                <button onClick={() => { setAddingFolder(false); setNewFolderName('') }} className="text-[#8696a0] text-xs shrink-0">✕</button>
              </div>
            ) : (
              <button onClick={() => setAddingFolder(true)}
                className="mt-2 text-[11px] text-[#00a884] hover:underline font-semibold text-left">
                + Add folder
              </button>
            )
          )}
        </div>

        {/* Main area */}
        <div className="flex-1 overflow-y-auto min-w-0">
          {!selectedFolder && (
            <div className="h-full flex items-center justify-center text-[#667781] text-sm p-6 text-center">
              Select a folder to see its SOP articles.
            </div>
          )}

          {selectedFolder && !article && (
            <div className="max-w-3xl mx-auto p-4 sm:p-6">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-lg font-bold text-[#e9edef]">📁 {selectedFolder.name}</h2>
                {canManage && (
                  <button onClick={handleCreateArticle}
                    className="px-3 py-1.5 rounded-lg bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c] shrink-0">
                    ➕ New Article
                  </button>
                )}
              </div>
              {articles.length === 0 ? (
                <div className="text-xs text-[#667781] italic">No articles in this folder yet.</div>
              ) : (
                <div className="space-y-2">
                  {articles.map(a => (
                    <button key={a.id} onClick={() => openArticle(a.id)}
                      className="w-full text-left bg-[#111b21] border border-[#222d34] hover:border-[#00a884] rounded-lg p-3 transition-colors">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#e9edef]">{a.title}</span>
                        {!a.is_published && <span className="text-[9px] bg-[#3a2a1a] text-[#dfa100] px-1.5 py-0.5 rounded font-semibold">DRAFT</span>}
                      </div>
                      {a.summary && <p className="text-xs text-[#8696a0] mt-1">{a.summary}</p>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {article && (
            <div className="max-w-3xl mx-auto p-4 sm:p-6">
              <button onClick={() => { setArticle(null); if (selectedFolder) window.history.pushState({}, '', `/sop/${selectedFolder.slug}`) }} className="text-xs text-[#8696a0] hover:text-[#e9edef] mb-3">
                ← Back to {selectedFolder?.name}
              </button>

              <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xl font-bold text-[#e9edef]">{article.title}</h1>
                    {!article.is_published && <span className="text-[9px] bg-[#3a2a1a] text-[#dfa100] px-1.5 py-0.5 rounded font-semibold">DRAFT</span>}
                  </div>
                  {article.summary && <p className="text-sm text-[#8696a0] mt-1">{article.summary}</p>}
                </div>
                {canManage && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button onClick={handleTogglePublish}
                      className="px-3 py-1.5 rounded-lg bg-[#202c33] text-xs font-semibold text-[#8696a0] hover:text-[#e9edef] border border-[#374248]">
                      {article.is_published ? '👁 Unpublish' : '🚫 Publish'}
                    </button>
                    <button onClick={() => setEditMode(m => !m)}
                      className="px-3 py-1.5 rounded-lg bg-[#00a884] text-white text-xs font-semibold hover:bg-[#06cf9c]">
                      {editMode ? '✓ Done' : '✏️ Edit'}
                    </button>
                    <button onClick={handleDeleteArticle}
                      className="px-3 py-1.5 rounded-lg bg-[#202c33] text-xs font-semibold text-[#f15c6d] hover:bg-[#2a3942] border border-[#374248]">
                      🗑
                    </button>
                  </div>
                )}
              </div>

              {audience === 'client' && <FaqLinkBox slug={article.slug} />}

              {editMode ? (
                <StepEditor articleId={article.id} steps={article.steps} onChanged={refetchArticle} />
              ) : article.steps.length === 0 ? (
                <div className="text-xs text-[#667781] italic">No steps yet.{canManage ? ' Click Edit to add some.' : ''}</div>
              ) : (
                <StepViewer steps={article.steps} />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// The whole point of this feature (Context/9.SOPinternalnFAQ.md §1): stop retyping WA
// explanations, send this link instead.
function FaqLinkBox({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}/faq/${slug}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard API unavailable — the URL is still selectable/visible below
    }
  }

  return (
    <div className="flex items-center gap-2 bg-[#0d2b24] border border-[#00a884]/30 rounded-lg px-3 py-2 mb-4 text-xs">
      <span className="text-[#00a884] shrink-0">🔗</span>
      <span className="text-[#8696a0] truncate flex-1">{url}</span>
      <button onClick={copy} className="text-[#00a884] font-semibold shrink-0 hover:underline">
        {copied ? '✓ Copied' : 'Copy link'}
      </button>
    </div>
  )
}
