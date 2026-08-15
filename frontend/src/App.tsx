import { useState, useEffect, useCallback, useRef } from 'react'
import Topbar from './components/Topbar'
import Sidebar from './components/Sidebar'
import ConversationList from './components/ConversationList'
import ChatView from './components/ChatView'
import Composer from './components/Composer'
import LeadInfoPanel from './components/LeadInfoPanel'
import EmptyState from './components/EmptyState'
import LogsPage from './components/LogsPage'
import LeadsTable from './components/LeadsTable'
import TemplateManager from './components/TemplateManager'
import SalesReportPage from './components/SalesReport'
import ActivityHistory from './components/ActivityHistory'
import ConversionAnalytics from './components/ConversionAnalytics'
import TeatherEvents from './components/TeatherEvents'
import { api, getToken } from './api'
import type { Lead, Chat, Template, ContactNode, User } from './types'

const PAGE_ROUTES: Record<string, string> = {
  '/': 'chat',
  '/chat': 'chat',
  '/table': 'table',
  '/templates': 'templates',
  '/salesreport': 'sales',
  '/salesreport/history': 'history',
  '/salesreport/analytics': 'analytics',
  '/teather': 'teather',
}

function getPageFromPath(): string {
  const path = window.location.pathname
  return PAGE_ROUTES[path] || 'chat'
}

function navigateTo(page: string) {
  const routeMap: Record<string, string> = {
    chat: '/',
    table: '/table',
    templates: '/templates',
    sales: '/salesreport',
    history: '/salesreport/history',
    analytics: '/salesreport/analytics',
    teather: '/teather',
  }
  const url = routeMap[page] || '/'
  window.history.pushState({ page }, '', url)
  window.dispatchEvent(new Event('popstate'))
}

export default function App({ user, onLogout }: { user?: User | null; onLogout?: () => void }) {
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
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [logsOpen, setLogsOpen] = useState(false)
  // Mobile (<lg) shows either the conversation list OR the chat pane, never both.
  // Desktop ignores this flag and always renders the split view.
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [currentPage, setCurrentPage] = useState<string>(getPageFromPath)
  const [tableLeads, setTableLeads] = useState<Lead[]>([])
  const [tableLoading, setTableLoading] = useState(false)
  const [tableSearch, setTableSearch] = useState('')
  const [tableStageFilter, setTableStageFilter] = useState('all')
  const [tableDateFrom, setTableDateFrom] = useState('')
  const [tableDateTo, setTableDateTo] = useState('')
  const chatRef = useRef<HTMLDivElement>(null)
  // Stable refs — declared here (React hooks must be top-level) but assigned
  // after loadLeads is defined below so the initial value is available.
  const selectedRef = useRef<any>(null)
  const loadLeadsRef = useRef<any>(null)
  const deepLinkHandledRef = useRef(false)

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

  useEffect(() => {
    const onPop = () => setCurrentPage(getPageFromPath())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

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

  // Load all leads for table view
  useEffect(() => {
    if (currentPage !== 'table') return
    setTableLoading(true)
    api.listLeads('all', '', 1, 9999).then(data => {
      if (data && data.leads) setTableLeads(data.leads)
    }).catch(() => {}).finally(() => setTableLoading(false))
  }, [currentPage, totalLeads])

  // Reload table data when leads change (new chat, status update, etc)
  useEffect(() => {
    if (currentPage !== 'table') return
    api.listLeads('all', '', 1, 9999).then(data => {
      if (data && data.leads) setTableLeads(data.leads)
    }).catch(() => {})
  }, [leads, currentPage])

  // WebSocket: real-time incoming WhatsApp messages.
  // A backend background poller pulls new WA messages from the WA server every
  // 3s, matches to leads, saves to DB, and broadcasts to all WS clients here.
  // No HTTP polling on the FE — this WS subscription is the only delivery channel.
  //
  // IMPORTANT: WS URL uses the SAME ORIGIN as the page (nginx proxies /ws/*
  // to backend:8603). Connecting directly to backend:8603 would fail because
  // port 8603 is bound to 127.0.0.1 only and not exposed via ufw. Going
  // through nginx also lets nginx handle TLS termination when HTTPS is added.
  // ── WebSocket with reconnect backoff ──
  // Previously the effect depended on [selected, loadLeads], causing the WS
  // to be destroyed and recreated on every re-render (the "WebSocket closed
  // before connection established" + "WS disconnected" infinite loop).
  // Now uses stable refs + empty deps — connects once and stays connected.
  const wsRef = useRef<WebSocket | null>(null)
  const wsRetriesRef = useRef(0)
  const wsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const wsUrl = `${proto}://${location.host}/ws/incoming?token=${encodeURIComponent(getToken() || '')}`

    const scheduleReconnect = () => {
      if (wsTimerRef.current) clearTimeout(wsTimerRef.current)
      if (wsRetriesRef.current >= 3) {
        console.warn('WS: max retries reached — refresh page to reconnect')
        return
      }
      const delay = Math.min(1000 * Math.pow(2, wsRetriesRef.current), 8000)
      wsRetriesRef.current++
      console.warn('WS: reconnect ' + wsRetriesRef.current + '/3 in ' + delay + 'ms')
      wsTimerRef.current = setTimeout(connect, delay)
    }

    const connect = () => {
      let ws: WebSocket
      try {
        ws = new WebSocket(wsUrl)
      } catch (e) {
        console.error('WS connect failed:', e)
        scheduleReconnect()
        return
      }
      wsRef.current = ws

      ws.onopen = () => {
        wsRetriesRef.current = 0 // reset backoff on successful connect
      }

      ws.onmessage = (ev) => {
        let data: any
        try { data = JSON.parse(ev.data) } catch { return }
        if (data.type === 'ping') return // keep-alive heartbeat, ignore
        if (data.type === 'incoming' && data.chat) {
          loadLeadsRef.current?.(1, false)
          const cur = selectedRef.current
          if (cur && data.lead_id === cur.id) {
            setChats(prev => {
              if (prev.some(c => c.id === data.chat.id)) return prev
              return [...prev, data.chat as Chat]
            })
            setTimeout(() => chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' }), 50)
          }
        }
      }

      ws.onerror = () => {} // handled by onclose
      ws.onclose = () => {
        wsRef.current = null
        scheduleReconnect()
      }
    }

    connect()

    return () => {
      if (wsTimerRef.current) clearTimeout(wsTimerRef.current)
      if (wsRef.current) { wsRef.current.close(); wsRef.current = null }
    }
  }, []) // empty deps — run once, stay connected

  const selectLead = useCallback(async (lead: Lead) => {
    setSelected(lead)
    setMobileChatOpen(true)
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

  // Deep-link: opened as /?contact_phone=...&event_title=...&organizer=...&contact_name=...
  // (e.g. from the Teather events table's "chat this contact" button, opened in a new tab).
  // Finds an existing lead with that phone or creates one — same as AddLeadForm — then opens its chat.
  useEffect(() => {
    if (currentPage !== 'chat') return
    if (deepLinkHandledRef.current) return
    const params = new URLSearchParams(window.location.search)
    const phone = params.get('contact_phone')
    if (!phone) return
    if (allLeads.length === 0) return // wait for allLeads to load before matching

    deepLinkHandledRef.current = true
    const normalizedPhone = phone.replace(/\D/g, '')
    const existing = allLeads.find(l => (l.current_phone || '').replace(/\D/g, '') === normalizedPhone)

    ;(async () => {
      let lead: Lead = existing as Lead
      if (!existing) {
        lead = await api.createLead({
          event_title: params.get('event_title') || 'Untitled',
          current_phone: phone,
          current_name: params.get('contact_name') || undefined,
          event_organizer: params.get('organizer') || undefined,
        })
        setAllLeads(prev => [...prev, lead])
        loadLeads(1, false)
      }
      window.history.replaceState({}, '', '/')
      await selectLead(lead)
    })()
  }, [currentPage, allLeads, loadLeads, selectLead])

  const handleSend = useCallback(async (message: string, isLlm: boolean, templateId?: string, pdfUrl?: string) => {
    if (!selected) return
    const chat = await api.sendMessage(selected.id, message, isLlm, templateId, pdfUrl)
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

  const handleStatusChange = useCallback(async (leadId: number, stage: string) => {
    await api.updateLead(leadId, { pipeline_stage: stage } as Partial<Lead>)
    loadLeads(1, false)
    if (selected?.id === leadId) {
      setSelected(prev => prev ? { ...prev, pipeline_stage: stage as Lead['pipeline_stage'] } : null)
    }
  }, [loadLeads, selected])

  const handleUpdateLead = useCallback(async (leadId: number, data: Partial<Lead>) => {
    await api.updateLead(leadId, data)
    setTableLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...data } : l))
  }, [])

  return (
    <div className="flex flex-col h-dvh overflow-hidden bg-[#0b141a]">
      <Topbar waReady={waReady} waCount={waCount} totalLeads={totalLeads} page={currentPage} onPageChange={(p) => { setCurrentPage(p); navigateTo(p); setMobileChatOpen(false) }} user={user} onLogout={onLogout} />

      <div className="flex flex-1 overflow-hidden">
        {currentPage === 'chat' && (
          <>
            <div className={`w-full lg:w-[380px] flex-shrink-0 border-r border-[#222d34] flex-col bg-[#0b141a] ${mobileChatOpen ? 'hidden lg:flex' : 'flex'}`}>
              <ConversationList
                tab={tab} onTabChange={(t) => { setTab(t); setPage(1) }}
                search={search} onSearchChange={setSearch}
                leads={leads} selectedId={selected?.id}
                hasMore={hasMore} onLoadMore={loadMore}
                onSelect={selectLead}
                loading={loading}
              />
            </div>

            <div className={`flex-1 flex-col bg-[#0b141a] overflow-hidden min-w-0 transition-all duration-200 ${sidebarOpen ? 'lg:pr-64' : 'pr-0'} ${mobileChatOpen ? 'flex' : 'hidden lg:flex'}`}>
              {!selected && <EmptyState />}

              {selected && (
                <>
                  <ChatView
                    lead={selected}
                    chats={chats}
                    chatRef={chatRef}
                    onBack={() => setMobileChatOpen(false)}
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
          </>
        )}

        {currentPage === 'table' && (
          <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${sidebarOpen ? 'lg:pr-64' : 'pr-0'}`}>
            <LeadsTable
              leads={tableLeads}
              loading={tableLoading}
              search={tableSearch}
              onSearchChange={setTableSearch}
              stageFilter={tableStageFilter}
              onStageFilterChange={setTableStageFilter}
              dateFrom={tableDateFrom}
              dateTo={tableDateTo}
              onDateFromChange={setTableDateFrom}
              onDateToChange={setTableDateTo}
              onStatusChange={handleStatusChange}
              onSelectLead={selectLead}
              onUpdateLead={handleUpdateLead}
            />
          </div>
        )}

        {currentPage === 'templates' && (
          <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${sidebarOpen ? 'lg:pr-64' : 'pr-0'}`}>
            <TemplateManager />
          </div>
        )}

        {currentPage === 'sales' && (
          <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${sidebarOpen ? 'lg:pr-64' : 'pr-0'}`}>
            <SalesReportPage
              onOpenHistory={() => { setCurrentPage('history'); navigateTo('history') }}
              onOpenAnalytics={() => { setCurrentPage('analytics'); navigateTo('analytics') }}
            />
          </div>
        )}

        {currentPage === 'history' && (
          <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${sidebarOpen ? 'lg:pr-64' : 'pr-0'}`}>
            <ActivityHistory onBack={() => { setCurrentPage('sales'); navigateTo('sales') }} />
          </div>
        )}

        {currentPage === 'analytics' && (
          <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${sidebarOpen ? 'lg:pr-64' : 'pr-0'}`}>
            <ConversionAnalytics onBack={() => { setCurrentPage('sales'); navigateTo('sales') }} />
          </div>
        )}

        {currentPage === 'teather' && (
          <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${sidebarOpen ? 'lg:pr-64' : 'pr-0'}`}>
            <TeatherEvents />
          </div>
        )}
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
