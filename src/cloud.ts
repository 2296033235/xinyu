// Separate, short-lived fictional data only. The normal Windows build does not call this endpoint.
export const online = import.meta.env.MODE === 'showcase'
export const basePath = import.meta.env.BASE_URL
export const entry = (isStaff = false) => basePath + (isStaff ? (online ? 'admin/' : 'admin') : '')
export const isStaff = location.pathname.replace(/\/$/, '') === entry(true).replace(/\/$/, '')
const service = 'https://xinyu-demo.2296033235.workers.dev'
const storageKey = 'xinyu.online.v1.room'
const tabKey = 'xinyu.online.v1.auth'
const permissionKey = 'xinyu.online.v1.permission'
let ephemeral = '',
  token = '',
  permission = false
function read(key: string) {
  try {
    return sessionStorage.getItem(key) || ''
  } catch {
    return key === tabKey ? token : permission ? 'ok' : ''
  }
}
function write(key: string, value: string) {
  if (key === tabKey) token = value
  else permission = !!value
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {}
}
function freshRoom() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) => v.toString(16).padStart(2, '0')).join(
    '',
  )
}
function pickRoom() {
  let r
  try {
    r = JSON.parse(localStorage.getItem(storageKey) || 'null')
  } catch {}
  if (!r || !/^[a-f0-9]{64}$/.test(r.key) || !Number.isFinite(r.until) || r.until <= Date.now()) {
    r = { key: ephemeral || freshRoom(), until: Date.now() + 86400000 }
    try {
      localStorage.setItem(storageKey, JSON.stringify(r))
    } catch {
      ephemeral = r.key
    }
  }
  return String(r.key)
}
let roomPromise: Promise<string> | null = null
function room() {
  return (roomPromise ??= navigator.locks
    ? navigator.locks.request(storageKey, pickRoom)
    : Promise.resolve(pickRoom()))
}
function promptAI(signal?: AbortSignal): Promise<boolean> {
  if (read(permissionKey) === 'ok') return Promise.resolve(true)
  return new Promise((resolve) => {
    const node = document.createElement('dialog')
    node.className = 'sheet xy-cloud-consent'
    node.setAttribute('aria-label', '云端 AI 演示说明')
    node.innerHTML =
      '<div class="stack"><h2>仅使用虚构内容体验 AI</h2><p>继续后，本次输入、相关对话上下文及你选择的记忆，或本次勾选的沙盘变化和讲述，将发给 Cloudflare Workers AI。工会助手只处理本次任务描述。</p><p>不要输入真实姓名、联系方式、健康状况、客户资料或企业内部信息。此处没有真人值守，不能用于诊断或急救。</p><small>本标签页内有效。每个演示空间最多 20 次模型调用，每分钟最多 6 次。工会助手处理复杂任务时可能需要两次调用。</small><div class="row"><button type="button" class="btn" autofocus>暂不发送</button><button type="button" class="btn primary">仅用虚构内容，继续</button></div></div>'
    let done = false
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      if (ok) write(permissionKey, 'ok')
      window.removeEventListener('hashchange', cancel)
      signal?.removeEventListener('abort', cancel)
      node.close()
      node.remove()
      resolve(ok)
    }
    const cancel = () => finish(false)
    node.addEventListener('cancel', cancel)
    window.addEventListener('hashchange', cancel)
    signal?.addEventListener('abort', cancel, { once: true })
    node.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => finish(i === 1)))
    document.body.append(node)
    node.showModal()
    if (signal?.aborted) cancel()
  })
}
export function revokeAI() {
  write(permissionKey, '')
}
export async function remote<T>(path: string, body?: any, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { 'x-xy-room': await room() }
  const id = read(tabKey)
  if (id) headers['x-xy-session'] = id
  const post = body !== undefined
  if (post) {
    headers['content-type'] = 'application/json'
    headers['idempotency-key'] = crypto.randomUUID()
  }
  if (['/chat/send', '/sand/invite', '/studio/ask'].includes(path)) {
    if (path === '/chat/send') {
      const { urgent, emergency } = await import('../server/safety.mjs')
      if (urgent(body.text)) return { text: body.text, reply: emergency, urgent: true } as T
    }
    if (!(await promptAI(signal))) throw Error('未发送给云端 AI。')
    headers['x-xy-ai'] = 'fictional-v1'
  }
  const res = await fetch(service + '/api' + path, {
    method: post ? 'POST' : 'GET',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
    headers,
    body: post ? JSON.stringify(body) : undefined,
  })
  const result = await res.json()
  if (res.status === 410) {
    try {
      localStorage.removeItem(storageKey)
    } catch {}
    write(tabKey, '')
    roomPromise = null
    ephemeral = ''
  }
  if (res.status === 401 && path !== '/login') {
    write(tabKey, '')
    window.dispatchEvent(new Event('expired'))
  }
  if (!res.ok) throw Error(result.error || '云端演示暂时不可用，请刷新重试')
  if (path === '/session' && !result.user) write(tabKey, '')
  if (path === '/login') {
    write(tabKey, result.session)
    revokeAI()
  }
  if (path === '/logout') {
    write(tabKey, '')
    revokeAI()
  }
  if (path === '/studio/export' && result.doc) {
    const { slides } = await import('../server/presentation.mjs')
    return { data: await slides(result.doc) } as T
  }
  return result as T
}
