import { useState, useEffect } from 'react'
import type { SopFolder, SopArticle, SopArticleSummary } from '../../types'
import { api } from '../../api'
import FolderTree from './FolderTree'
import StepViewer from './StepViewer'

function slugFromPath(): string | null {
  const m = window.location.pathname.match(/^\/faq\/(.+)$/)
  return m ? decodeURIComponent(m[1]) : null
}

// Client-facing FAQ — fully public (no login), mounted BEFORE Root.tsx's auth check.
// This is the page a shareable link like /faq/export-dashboard-data points to.
// See Context/9.SOPinternalnFAQ.md §6/§8.3.
export default function FaqPublic() {
  const [folders, setFolders] = useState<SopFolder[]>([])
  const [selectedFolder, setSelectedFolder] = useState<SopFolder | null>(null)
  const [article, setArticle] = useState<SopArticle | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loading, setLoading] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(false)

  useEffect(() => {
    api.faq.listFolders().then(setFolders).catch(() => {}).finally(() => setLoading(false))
    const slug = slugFromPath()
    if (slug) {
      api.faq.getArticle(slug).then(setArticle).catch(() => setNotFound(true))
    }
  }, [])

  const openArticle = (a: { id: number; slug: string }) => {
    api.faq.getArticle(a.slug).then(art => {
      setArticle(art)
      window.history.pushState({}, '', `/faq/${art.slug}`)
    })
  }

  const goHome = () => {
    setArticle(null)
    setNotFound(false)
    window.history.pushState({}, '', '/faq')
  }

  return (
    <div className="flex flex-col h-dvh overflow-hidden bg-[#0b141a]">
      <div className="h-14 flex items-center gap-3 px-4 bg-[#111b21] border-b border-[#222d34] shrink-0">
        <button onClick={goHome} className="text-base font-bold text-[#e9edef] flex items-center gap-2 truncate">
          ❓ <span className="truncate">Help & FAQ</span>
        </button>
        <button onClick={() => setSidebarOpen(o => !o)} className="ml-auto lg:hidden text-[#8696a0] hover:text-[#e9edef] text-sm">
          {sidebarOpen ? '✕' : '☰ Topics'}
        </button>
      </div>

      <div className="flex flex-1 overflow-hidden relative">
        <div className={`w-64 shrink-0 border-r border-[#222d34] bg-[#111b21] overflow-y-auto p-3 flex-col absolute lg:static z-20 h-[calc(100dvh-3.5rem)] lg:h-auto ${sidebarOpen ? 'flex' : 'hidden lg:flex'}`}>
          <div className="text-[10px] text-[#667781] uppercase tracking-wider font-semibold mb-2">Topics</div>
          {loading ? (
            <div className="text-xs text-[#667781]">Loading...</div>
          ) : folders.length === 0 ? (
            <div className="text-xs text-[#667781] italic">No FAQ topics yet.</div>
          ) : (
            <FolderTree
              folders={folders} selectedId={selectedFolder?.id ?? null}
              onSelect={f => { setSelectedFolder(f); setArticle(null); setNotFound(false); setSidebarOpen(false) }}
            />
          )}
        </div>

        <div className="flex-1 overflow-y-auto min-w-0">
          {notFound && (
            <div className="h-full flex items-center justify-center text-[#667781] text-sm p-6 text-center">
              This page doesn't exist (or isn't published anymore).
            </div>
          )}

          {!notFound && !selectedFolder && !article && (
            <div className="h-full flex items-center justify-center text-[#667781] text-sm p-6 text-center">
              Select a topic to browse its FAQ articles.
            </div>
          )}

          {selectedFolder && !article && (
            <FolderArticleList folder={selectedFolder} onOpen={openArticle} />
          )}

          {article && (
            <div className="max-w-3xl mx-auto p-4 sm:p-6">
              <button onClick={() => setArticle(null)} className="text-xs text-[#8696a0] hover:text-[#e9edef] mb-3">
                ← Back
              </button>
              <h1 className="text-xl font-bold text-[#e9edef] mb-1">{article.title}</h1>
              {article.summary && <p className="text-sm text-[#8696a0] mb-4">{article.summary}</p>}
              {article.steps.length === 0 ? (
                <div className="text-xs text-[#667781] italic">No content yet.</div>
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

function FolderArticleList({ folder, onOpen }: { folder: SopFolder; onOpen: (a: SopArticleSummary) => void }) {
  const [articles, setArticles] = useState<SopArticleSummary[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    api.faq.listArticles(folder.id).then(setArticles).catch(() => {}).finally(() => setLoading(false))
  }, [folder.id])

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6">
      <h2 className="text-lg font-bold text-[#e9edef] mb-4">📁 {folder.name}</h2>
      {loading ? (
        <div className="text-xs text-[#667781]">Loading...</div>
      ) : articles.length === 0 ? (
        <div className="text-xs text-[#667781] italic">No FAQ articles in this topic yet.</div>
      ) : (
        <div className="space-y-2">
          {articles.map(a => (
            <button key={a.id} onClick={() => onOpen(a)}
              className="w-full text-left bg-[#111b21] border border-[#222d34] hover:border-[#00a884] rounded-lg p-3 transition-colors">
              <span className="text-sm font-semibold text-[#e9edef]">{a.title}</span>
              {a.summary && <p className="text-xs text-[#8696a0] mt-1">{a.summary}</p>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
