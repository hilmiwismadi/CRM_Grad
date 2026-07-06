import { useState, useEffect, useCallback, useRef } from 'react'
import Topbar from './components/Topbar'
import Sidebar from './components/Sidebar'
import ConversationList from './components/ConversationList'
import ChatView from './components/ChatView'
import Composer from './components/Composer'
import LeadInfoPanel from './components/LeadInfoPanel'
import EmptyState from './components/EmptyState'
import LogsPage from './components/LogsPage'
import { api } from './api'
import type { Lead, Chat, Template, ContactNode } from './types'

export default function App() {
  const [leads, setLeads] = useState<Lead[]>([])
  const [allLeads, setAllLeads] = useState<Lead[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [selected, setSelected] = useState<Lead | null>(null)
  const [chats, setChats] = useState<Chat[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [contacts, setContacts] = useState<ContactNode[]>([])
  const [tab, setTab] = useState('all')
  const [search, setSearch] = useState('')
  const [waReady, setWaReady] = useState(false)
  const [waCount, setWaCount] = useState(0)
  const [totalLeads, setTotalLeads] = useState(0)
  const [loading, setLoading] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [logsOpen, setLogsOpen] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)

  const loadLeads = useCallback(async (pageNum: number = 1, append: boolean = false) => {
    try {
      const data = await api.listLeads(tab, search, pageNum)
      if (!data || !data.leads) return
      if (append) {
        setLeads(prev => [...prev, ...data.leads])
      } else {
        setLeads(data.leads)
      }
      setTotal(data.total)
      setHasMore(data.leads.length === data.per_page && (pageNum * data.per_page) < data.total)
      setPage(pageNum)
      setTotalLeads(data.total)
    } catch (e) {
      console.error('Failed to load leads:', e)
    } finally {
      setLoading(false)
    }
  }, [tab, search])

  useEffect(() => { loadLeads(1, false) }, [loadLeads])

  // Load ALL leads for the sidebar dropdown (not paginated)
  useEffect(() => {
    api.listLeads('all', '', 1, 9999).then(data => {
      if (data && data.leads) setAllLeads(data.leads)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    api.getWaStatus().then(s => {
      setWaReady(s.state === 'ready')
      setWaCount(s.whitelistCount || 0)
    })
    api.listTemplates().then(setTemplates)
  }, [])

  // Poll incoming WhatsApp messages every 3s
  const lastWaId = useRef(0)
  useEffect(() => {
    const poll = async () => {
      try {
        const result = await api.pollIncoming(lastWaId.current)
        lastWaId.current = result.lastId
        if (result.messages.length > 0) {
          loadLeads(1, false)
          for (const msg of result.messages) {
            if (selected && msg.lead_id === selected.id) {
              const ch = await api.listChats(selected.id, selected.current_phone || undefined)
              setChats(ch)
              setTimeout(() => chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' }), 100)
            }
          }
        }
      } catch {}
    }
    const interval = setInterval(poll, 3000)
    poll()
    return () => clearInterval(interval)
  }, [selected, loadLeads])

  const selectLead = useCallback(async (lead: Lead) => {
    setSelected(lead)
    const [ch, cn] = await Promise.all([
      api.listChats(lead.id, lead.current_phone || undefined),
      api.listContactNodes(lead.id),
    ])
    setChats(ch)
    setContacts(cn)
    setTimeout(() => {
      chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' })
    }, 100)
  }, [])

  const handleSend = useCallback(async (message: string, isLlm: boolean, templateId?: string) => {
    if (!selected) return
    const chat = await api.sendMessage(selected.id, message, isLlm, templateId)
    setChats(prev => [...prev, chat])
    setTimeout(() => {
      chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' })
    }, 100)
  }, [selected])

  const handleDraft = useCallback(async (message: string, isLlm: boolean, templateId?: string) => {
    if (!selected) return
    const chat = await api.saveDraft(selected.id, message, isLlm, templateId)
    setChats(prev => [...prev, chat])
  }, [selected])

  const handleSwitchContact = useCallback(async (node: ContactNode) => {
    if (!selected) return
    const newName = node.name || node.phone
    const leadId = selected.id
    await api.updateLead(leadId, {
      current_name: newName,
      current_phone: node.phone,
    } as Partial<Lead>)
    await api.saveDraft(leadId,
      `📞 Switched to: ${newName}${node.role ? ` (${node.role})` : ''}${node.is_first_hand ? ' — 1st Hand' : ''}`,
      false, 'system')
    // Clear + reload to ensure ChatView picks up the new contact_phone filter
    setChats([])
    const ch = await api.listChats(leadId, node.phone)
    setSelected(prev => prev ? { ...prev, current_name: newName, current_phone: node.phone } : null)
    setChats(ch)
    loadLeads(1, false)
    setTimeout(() => chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' }), 100)
  }, [selected, loadLeads])

  const handleSync = useCallback(async () => {
    const result = await api.syncFromScraper()
    loadLeads(1, false)
    api.listLeads('all', '', 1, 9999).then(data => {
      if (data && data.leads) setAllLeads(data.leads)
    })
    return result
  }, [loadLeads])

  const loadMore = () => {
    const nextPage = page + 1
    loadLeads(nextPage, true)
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-[#0b141a]">
      <Topbar waReady={waReady} waCount={waCount} totalLeads={totalLeads} />

      <div className="flex flex-1 overflow-hidden">
        <div className="w-[380px] flex-shrink-0 border-r border-[#222d34] flex flex-col bg-[#0b141a]">
          <ConversationList
            tab={tab} onTabChange={(t) => { setTab(t); setPage(1) }}
            search={search} onSearchChange={setSearch}
            leads={leads} selectedId={selected?.id}
            hasMore={hasMore} onLoadMore={loadMore}
            onSelect={selectLead}
            loading={loading}
          />
        </div>

        <div className={`flex-1 flex flex-col bg-[#0b141a] overflow-hidden min-w-0 transition-all duration-200 ${sidebarOpen ? 'pr-64' : 'pr-0'}`}>
          {!selected && <EmptyState />}

          {selected && (
            <>
              <ChatView
                lead={selected}
                chats={chats}
                chatRef={chatRef}
              />

              <Composer
                lead={selected}
                templates={templates}
                onSend={handleSend}
                onDraft={handleDraft}
              />

              <LeadInfoPanel
                lead={selected}
                contacts={contacts}
                onStageChange={async (stage) => {
                  await api.updateLead(selected.id, { pipeline_stage: stage } as Partial<Lead>)
                  setSelected(prev => prev ? { ...prev, pipeline_stage: stage as Lead['pipeline_stage'] } : null)
                }}
                onLeadUpdate={(data) => setSelected(prev => prev ? { ...prev, ...data } : null)}
                onContactAdded={() => api.listContactNodes(selected.id).then(setContacts)}
                onSwitchContact={handleSwitchContact}
              />
            </>
          )}
        </div>
      </div>

      <Sidebar
        leads={leads}
        allLeads={allLeads.length > 0 ? allLeads : leads}
        waReady={waReady}
        waCount={waCount}
        waState={waReady ? 'ready' : 'unknown'}
        onSync={handleSync}
        total={total}
        onWaConnected={() => {
          api.getWaStatus().then(s => {
            setWaReady(s.state === 'ready')
            setWaCount(s.whitelistCount || 0)
          })
        }}
        onSelectLead={selectLead}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
        onOpenLogs={() => setLogsOpen(true)}
      />

      {logsOpen && <LogsPage onClose={() => setLogsOpen(false)} />}
    </div>
  )
}
