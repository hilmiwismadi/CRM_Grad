import { useState } from 'react'
import { api, setToken } from '../api'
import type { User } from '../types'

export default function Login({ onLoggedIn }: { onLoggedIn: (user: User) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(''); setBusy(true)
    try {
      const { token, user } = await api.login(username.trim(), password)
      setToken(token)
      onLoggedIn(user)
    } catch {
      setError('Invalid username or password')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="h-dvh flex items-center justify-center bg-[#0b141a] px-4">
      <form onSubmit={submit}
        className="w-full max-w-[360px] bg-[#111b21] border border-[#222d34] rounded-2xl p-6 sm:p-8 shadow-2xl">
        <div className="text-center mb-6">
          <div className="text-3xl mb-2">📊</div>
          <h1 className="text-xl font-bold text-[#e9edef]">Roetix CRM</h1>
          <p className="text-xs text-[#8696a0] mt-1">Sign in to continue</p>
        </div>

        <label className="text-[11px] text-[#8696a0] block mb-1">Username</label>
        <input
          value={username} onChange={e => setUsername(e.target.value)}
          autoFocus autoComplete="username" placeholder="you@av.com"
          className="w-full mb-3 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none border border-transparent focus:border-[#00a884]" />

        <label className="text-[11px] text-[#8696a0] block mb-1">Password</label>
        <input
          type="password" value={password} onChange={e => setPassword(e.target.value)}
          autoComplete="current-password" placeholder="••••••••"
          className="w-full mb-4 px-3 py-2 rounded-lg bg-[#202c33] text-[#e9edef] text-sm outline-none border border-transparent focus:border-[#00a884]" />

        {error && <div className="text-xs text-red-400 mb-3">{error}</div>}

        <button type="submit" disabled={busy || !username || !password}
          className="w-full py-2.5 rounded-lg bg-[#00a884] text-white text-sm font-semibold hover:bg-[#06cf9c] disabled:opacity-50 transition-colors">
          {busy ? 'Signing in…' : 'Sign In'}
        </button>
      </form>
    </div>
  )
}
