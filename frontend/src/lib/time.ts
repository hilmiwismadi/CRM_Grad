const WIB_OFFSET = 7 * 60 * 60 * 1000

export function toWIB(ts: string | null | undefined): Date | null {
  if (!ts) return null
  const d = new Date(ts)
  if (isNaN(d.getTime())) return null
  return new Date(d.getTime() + WIB_OFFSET - d.getTimezoneOffset() * 60000)
}

function pad(n: number): string {
  return n.toString().padStart(2, '0')
}

export function fmtTime(ts: string | null | undefined): string {
  const d = toWIB(ts)
  if (!d) return ''
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

export function fmtDateHeader(ts: string): string {
  const d = toWIB(ts)
  if (!d) return ''
  const now = toWIB(new Date().toISOString())!
  if (d.toDateString() === now.toDateString()) return 'Today'
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export function fmtConvTime(ts: string | null | undefined): string {
  const d = toWIB(ts)
  if (!d) return ''
  const now = toWIB(new Date().toISOString())!
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  if (d.toDateString() === now.toDateString()) return time
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' })
}
