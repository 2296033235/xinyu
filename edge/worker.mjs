// Isolated public demo only. No production identities, database, mail or local model endpoint.
import { DurableObject } from 'cloudflare:workers'
import { Buffer } from 'node:buffer'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { protect } from '../server/protect.mjs'
import { departments, seedUsers } from '../server/roster.mjs'
import survey from '../server/survey.mjs'
import community from '../server/community.mjs'
import sand from '../server/sand.mjs'
import chat from '../server/chat.mjs'
import studio from '../server/studio.mjs'
import { urgent } from '../server/safety.mjs'

const origin = 'https://2296033235.github.io'
const web = origin + '/xinyu/'
const maxBody = 160 * 1024
const life = 86400000
const model = '@cf/zai-org/glm-4.7-flash'
const valid = (t) => typeof t === 'string' && /^[0-9a-f]{64}$/.test(t)
function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
function reportError(e) {
  if (e.status >= 400 && e.status < 600) return { status: e.status, data: { error: e.message } }
  // Do not record request bodies, URLs, credentials, IDs or full database errors.
  console.error(JSON.stringify({ component: 'demo', error: e.name || 'Error' }))
  return { status: 500, data: { error: '演示服务暂时不可用，请稍后重试' } }
}
async function payload(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
    fail(415, '请发送 JSON')
  const size = Number(request.headers.get('content-length'))
  if (size > maxBody) fail(413, '请求内容过大')
  const reader = request.body?.getReader()
  if (!reader) fail(400, '缺少请求体')
  let count = 0,
    raw = ''
  const decoder = new TextDecoder()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    count += value.byteLength
    if (count > maxBody) {
      await reader.cancel()
      fail(413, '内容过大，请精简后重试')
    }
    raw += decoder.decode(value, { stream: true })
  }
  let obj
  try {
    obj = JSON.parse(raw + decoder.decode())
  } catch {
    fail(400, '请求格式错误')
  }
  if (!obj || Array.isArray(obj) || typeof obj !== 'object') fail(400, '请发送对象')
  return obj
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/health')
      return Response.json(
        { service: 'xinyu', mode: 'isolated-demo' },
        { headers: { 'cache-control': 'no-store' } },
      )
    if (!url.pathname.startsWith('/api/'))
      return Response.redirect(web + (url.pathname.startsWith('/admin') ? 'admin/' : ''), 302)
    const source = request.headers.get('origin')
    if (source !== origin) return new Response('仅限心屿项目演示页面', { status: 403 })
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, x-xy-room, x-xy-session, x-xy-ai, idempotency-key',
      'access-control-max-age': '1800',
      vary: 'Origin',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    let result
    try {
      if (!['GET', 'POST'].includes(request.method)) fail(405, '不支持该方法')
      const room = request.headers.get('x-xy-room'),
        session = request.headers.get('x-xy-session') || ''
      if (!valid(room) || (session && !valid(session))) fail(400, '演示空间无效')
      const path = url.pathname.slice(4)
      if (path.length > 160 || url.search.length > 200) fail(400, '请求格式错误')
      const body = request.method === 'POST' ? await payload(request) : {}
      const id = request.headers.get('idempotency-key') || ''
      if (id.length > 80) fail(400, '请求标识过长')
      const name = createHash('sha256')
        .update('room:1:' + room)
        .digest('hex')
      result = await env.ROOMS.getByName(name).serve({
        path,
        method: request.method,
        query: Object.fromEntries(url.searchParams),
        body,
        session,
        id,
        aiAccepted: request.headers.get('x-xy-ai') === 'fictional-v1',
      })
    } catch (e) {
      result = reportError(e)
    }
    return Response.json(result.data ?? { ok: true }, { status: result.status, headers })
  },
}

// This coordination object stores ONLY aggregate admission counters, never prompts or identities.
export class DemoQuota extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS daily(day INTEGER PRIMARY KEY, invokes INTEGER, budget INTEGER)',
    )
  }
  reserve(units) {
    if (!Number.isSafeInteger(units) || units < 1 || units > 600) return false
    const day = Math.floor(Date.now() / life),
      sql = this.ctx.storage.sql
    return this.ctx.storage.transactionSync(() => {
      sql.exec('DELETE FROM daily WHERE day<?', day)
      sql.exec('INSERT OR IGNORE INTO daily VALUES(?,0,0)', day)
      return (
        sql
          .exec(
            'UPDATE daily SET invokes=invokes+1,budget=budget+? WHERE day=? AND invokes<100 AND budget+?<=5400 RETURNING invokes',
            units,
            day,
            units,
          )
          .toArray().length === 1
      )
    })
  }
}
function dbAdapter(storage) {
  const sql = storage.sql
  const db = {
    exec(text) {
      for (const stmt of text.split(';')) if (stmt.trim()) sql.exec(stmt).toArray()
    },
    prepare(text) {
      return {
        get: (...args) => sql.exec(text, ...args).toArray()[0],
        all: (...args) => sql.exec(text, ...args).toArray(),
        run: (...args) => {
          const cursor = sql.exec(text, ...args)
          cursor.toArray()
          return { changes: cursor.rowsWritten }
        },
      }
    },
  }
  let depth = 0
  const tx = (fn) => {
    if (depth) return fn()
    return storage.transactionSync(() => {
      depth++
      try {
        const v = fn()
        if (v instanceof Promise) throw Error('sync only')
        return v
      } finally {
        depth--
      }
    })
  }
  return { db, tx }
}
export class XinyuRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.dead = false
    this.ctx.blockConcurrencyWhile(async () => {
      this.setup()
      if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(this.expires)
    })
  }
  setup() {
    const { db, tx } = dbAdapter(this.ctx.storage)
    this.db = db
    db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
   CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,role TEXT,dept TEXT,job TEXT,active INTEGER DEFAULT 1,hash TEXT);
   CREATE TABLE IF NOT EXISTS auth(token TEXT PRIMARY KEY,uid TEXT,expires INTEGER);
   CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY,uid TEXT,title TEXT,body TEXT,route TEXT,time INTEGER,seen INTEGER DEFAULT 0);
   CREATE INDEX IF NOT EXISTS inbox_user ON inbox(uid,time);
   CREATE TABLE IF NOT EXISTS dedupe(id TEXT PRIMARY KEY,expires INTEGER);
   CREATE TABLE IF NOT EXISTS buckets(k TEXT PRIMARY KEY,requests INTEGER,expires INTEGER)`)
    const get = (k) => db.prepare('SELECT v FROM settings WHERE k=?').get(k)?.v
    const put = (k, v) => db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(k, String(v))
    const routes = [],
      modules = {}
    const route = (method) => (path, roles, fn) =>
      routes.push({
        method,
        pattern: new RegExp('^' + path.replace(/:([A-Za-z0-9_]+)/g, '(?<$1>[^/]+)') + '$'),
        fn,
        roles,
      })
    this.get = route('GET')
    this.post = route('POST')
    this.routes = routes
    this.modules = modules
    const notify = (uid, title, body, route) =>
      db
        .prepare('INSERT INTO inbox(uid,title,body,route,time) VALUES(?,?,?,?,?)')
        .run(uid, title, body, route, Date.now())
    tx(() => {
      const key = get('key') || randomBytes(32).toString('hex')
      this.expires = Number(get('expires') || Date.now() + life)
      const protection = protect(Buffer.from(key, 'hex'))
      this.digest = protection.digest
      const api = {
        db,
        tx,
        modules,
        fail,
        notify,
        departments,
        ...protection,
        get: this.get,
        post: this.post,
        demo: true,
        online: true,
        ai: this.generate.bind(this),
        audit: () => {},
      }
      for (const [k, fn] of Object.entries({ survey, community, sand, chat, studio }))
        modules[k] = fn(api) || {}
      if (!get('ready')) {
        put('key', key)
        put('expires', this.expires)
        seedUsers(db, 'demo-only')
        for (const mod of Object.values(modules)) mod.seed?.()
        put('ready', '1')
      }
    })
    const roles = ['employee', 'union', 'care', 'leader']
    this.get('/session', null, ({ user }) => ({
      user,
      demo: true,
      online: true,
      expires: this.expires,
      departments,
    }))
    this.post('/login', null, ({ body, token }) => {
      this.limit('signin', 25, 60000)
      if (typeof body.id !== 'string' || !same(body.password, 'Island!2026')) fail(401, '请使用演示账号')
      const user = this.account(body.id)
      if (!user) fail(401, '请选择演示身份')
      const session = randomBytes(32).toString('hex')
      db.prepare('DELETE FROM auth WHERE token=? OR expires<=?').run(token, Date.now())
      db.prepare('INSERT INTO auth VALUES(?,?,?)').run(this.digest(session), user.id, this.expires)
      return { user, session, demo: true, online: true, expires: this.expires, departments }
    })
    this.post('/logout', roles, ({ token }) => {
      db.prepare('DELETE FROM auth WHERE token=?').run(token)
    })
    this.get('/inbox', roles, ({ user }) => ({
      items: db
        .prepare(
          'SELECT id,title,body,route,time,seen FROM inbox WHERE uid=? ORDER BY time DESC,id DESC LIMIT 100',
        )
        .all(user.id),
    }))
    this.post('/inbox/seen', roles, ({ user, body }) => {
      db.prepare('UPDATE inbox SET seen=1 WHERE uid=? AND (?=0 OR id=?)').run(user.id, +body.id, +body.id)
    })
    this.get('/overview', ['employee', 'union'], ({ user }) => ({
      calendar: modules.community.calendar(user),
      ...(user.role === 'employee'
        ? { recent: modules.sand.recent(user), learning: modules.studio.recent(user) }
        : modules.studio.stats(user)),
    }))
  }
  account(id) {
    return this.db.prepare('SELECT id,name,role,dept,job FROM users WHERE active=1 AND id=?').get(id) || null
  }
  limit(k, n, interval) {
    const now = Date.now()
    const bucket = this.db.prepare('SELECT * FROM buckets WHERE k=?').get(k)
    if (!bucket || bucket.expires <= now)
      this.db.prepare('INSERT OR REPLACE INTO buckets VALUES(?,1,?)').run(k, now + interval)
    else if (bucket.requests >= n)
      fail(429, k.startsWith('ai') ? '本演示空间的 AI 次数已用完，请稍后再试。' : '操作较频繁，请稍后再试')
    else this.db.prepare('UPDATE buckets SET requests=requests+1 WHERE k=?').run(k)
  }
  async generate(messages, { maxTokens = 360, json = false, signal } = {}) {
    const bytes = new TextEncoder().encode(JSON.stringify(messages)).byteLength
    if (bytes > 19500) fail(413, '本次上下文较长，请先结束当前演示对话')
    this.limit('ai-minute', 6, 60000)
    this.limit('ai-total', 20, life)
    const cap = Math.max(110, Math.min(maxTokens, 1500))
    const units = Math.ceil((bytes + 360) * 0.0055 + cap * 0.0364) + 1
    if (!(await this.env.QUOTA.getByName('ai-daily').reserve(units)))
      fail(429, '本站今天的 AI 体验额度已用完，其他功能仍可使用。')
    if (signal?.aborted || this.dead) fail(409, '本次请求已停止')
    let r
    try {
      r = await this.env.AI.run(model, {
        messages,
        max_completion_tokens: cap,
        temperature: json ? 0.3 : 0.48,
        chat_template_kwargs: { enable_thinking: false },
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      })
    } catch {
      fail(503, '云端模型暂时不可用。可以先试试沙盘、放松练习或心灵课堂。')
    }
    const content = r?.choices?.[0]?.message?.content ?? r?.response
    if (!content || r.choices?.[0]?.finish_reason === 'length')
      fail(502, '模型返回不完整，请换一句更简短的描述。')
    const answer = typeof content === 'string' ? content.trim() : JSON.stringify(content)
    if (this.dead || Date.now() >= this.expires) fail(410, '此演示空间已过期，请刷新页面')
    return answer.replace(/^```(?:json)?\s*|\s*```$/g, '')
  }
  async schedule() {
    const candidates = [this.expires]
    for (const [table, field, condition] of [
      ['schedules', 'at', "state='已排程'"],
      ['sv_batches', 'ends', 'closed=0'],
      ['sv_batches', 'starts', 'closed=0 AND invited=0'],
      ['sv_care', 'expires', 'details IS NOT NULL'],
    ]) {
      const t = this.db
        .prepare('SELECT min(' + field + ') AS t FROM ' + table + ' WHERE ' + condition)
        .get()?.t
      if (t) candidates.push(t)
    }
    const next = Math.max(Date.now() + 1000, Math.min(...candidates))
    const previous = await this.ctx.storage.getAlarm()
    if (!previous || next < previous) await this.ctx.storage.setAlarm(next)
  }
  async alarm() {
    if (this.dead || Date.now() >= this.expires) {
      this.dead = true
      await this.ctx.storage.deleteAll()
      return
    }
    this.modules.survey.tick()
    this.modules.studio.tick()
    await this.schedule()
  }
  async serve({ method, path, query, body, session, id, aiAccepted }) {
    try {
      if (this.dead || Date.now() >= this.expires) fail(410, '本次演示已结束，请刷新进入新空间')
      const rule = this.routes.find((r) => r.method === method && r.pattern.test(path))
      if (!rule) fail(404, '没有这个页面')
      const token = this.digest(session)
      const uid =
        session &&
        this.db.prepare('SELECT uid FROM auth WHERE token=? AND expires>?').get(token, Date.now())?.uid
      const user = uid ? this.account(uid) : null
      if (rule.roles && !user) fail(401, '请重新进入演示')
      if (rule.roles && !rule.roles.includes(user.role)) fail(403, '当前身份不能访问此内容')
      if (path === '/demo/clear') fail(403, '不可操作')
      if (
        ['/chat/send', '/studio/ask', '/sand/invite'].includes(path) &&
        !aiAccepted &&
        !(path === '/chat/send' && urgent(body?.text))
      )
        fail(428, '请先确认云端 AI 演示提示')
      if (method === 'POST' && path !== '/login') {
        this.limit('writes', 100, 60000)
        this.limit('room', 1200, life)
        if (
          this.ctx.storage.sql.databaseSize > 16 * 1024 * 1024 &&
          !['/logout', '/chat/clear'].includes(path)
        )
          fail(413, '演示空间已满，请重新开始演示')
      }
      if (method === 'POST' && id) {
        this.db.prepare('DELETE FROM dedupe WHERE expires<=?').run(Date.now())
        const inserted = this.db
          .prepare('INSERT OR IGNORE INTO dedupe VALUES(?,?)')
          .run(this.digest(token + ':' + path + ':' + id), Date.now() + 120000)
        if (!inserted.changes) fail(409, '已经收到此请求')
      }
      const data = await rule.fn({
        user,
        token,
        body,
        params: rule.pattern.exec(path).groups || {},
        query,
        signal: AbortSignal.timeout(60000),
      })
      if (method === 'POST' && /^\/(calendar|survey)/.test(path)) await this.schedule()
      return { status: 200, data: data ?? { ok: true } }
    } catch (e) {
      return reportError(e)
    }
  }
}
