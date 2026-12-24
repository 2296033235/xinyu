import { online, remote } from './cloud'
export type User = {
  id: string
  name: string
  role: 'employee' | 'union' | 'leader' | 'care'
  dept: string
  job: string
}
export type PageProps = {
  user: User
  route: string
  go: (route: string) => void
  toast: (msg: string) => void
}
let csrf = ''
export function setToken(s: string) {
  csrf = s
}
export async function api<T = any>(path: string, body?: any, signal?: AbortSignal): Promise<T> {
  if (online) return remote<T>(path, body, signal)
  const post = body !== undefined
  const r = await fetch('/api' + path, {
    method: post ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers: post
      ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Idempotency-Key': crypto.randomUUID() }
      : csrf
        ? { 'X-Session-Check': csrf }
        : {},
    body: post ? JSON.stringify(body) : undefined,
  })
  if (r.status === 401 && path !== '/login') window.dispatchEvent(new Event('expired'))
  const result = await r.json()
  if (!r.ok) throw new Error(result.error || '服务暂时不可用，请稍后重试')
  return result
}
export function localTime(time: number) {
  return new Date(time).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export function saveFile(base64: string, filename: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]))
  a.download = filename
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
