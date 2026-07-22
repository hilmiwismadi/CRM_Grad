import { useEffect, useState } from 'react'
import App from './App'
import Login from './components/Login'
import { api, getToken, setToken, setUnauthorizedHandler } from './api'
import type { User } from './types'

// Auth gate: mounts <App> only when logged in, so App's data effects never fire
// (and never 401) before authentication.
export default function Root() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    // Any 401 anywhere bounces back to the login screen.
    setUnauthorizedHandler(() => setUser(null))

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

  if (checking) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#0b141a] text-[#8696a0] text-sm">
        Loading…
      </div>
    )
  }

  if (!user) return <Login onLoggedIn={setUser} />

  return <App user={user} onLogout={handleLogout} />
}
