import { useEffect, useState } from 'react'
import App from './App'
import Login from './components/Login'
import SopPage from './components/sop/SopPage'
import FaqPublic from './components/sop/FaqPublic'
import { api, getToken, setToken, setUnauthorizedHandler } from './api'
import type { User } from './types'

// Router-ish entry point. /faq/* is the public client-facing FAQ — it must be reachable
// with ZERO login, so it's checked BEFORE the auth gate below. /sop/* is the internal SOP
// knowledge base — auth-gated like the CRM, but rendered as its own standalone page, not
// as a tab inside <App>. Both are separate routing from the CRM itself (see
// Context/9.SOPinternalnFAQ.md §6/§8.1 — "routing terpisah dari CRM").
const path = window.location.pathname
const isPublicFaq = path === '/faq' || path.startsWith('/faq/')
const isInternalSop = path === '/sop' || path.startsWith('/sop/')

// Auth gate: mounts <App> only when logged in, so App's data effects never fire
// (and never 401) before authentication.
export default function Root() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    // Any 401 anywhere bounces back to the login screen.
    setUnauthorizedHandler(() => setUser(null))

    if (isPublicFaq) { setChecking(false); return } // no token needed, skip validation entirely
    if (!getToken()) { setChecking(false); return }
    // Validate the stored token against the server.
    api.me()
      .then(u => setUser(u))
      .catch(() => setToken(null))
      .finally(() => setChecking(false))
  }, [])

  function handleLogout() {
    api.logout().catch(() => {}).finally(() => { setToken(null); setUser(null) })
  }

  // Public FAQ: render immediately, no auth check of any kind.
  if (isPublicFaq) return <FaqPublic />

  if (checking) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[#0b141a] text-[#8696a0] text-sm">
        Loading…
      </div>
    )
  }

  if (!user) return <Login onLoggedIn={setUser} />

  if (isInternalSop) return <SopPage user={user} onLogout={handleLogout} />

  return <App user={user} onLogout={handleLogout} />
}
