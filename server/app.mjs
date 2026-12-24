import { approvedSupport } from './survey-policy.mjs'
import nodemailer from 'nodemailer'
import { slides } from './presentation.mjs'
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, extname, sep } from 'node:path'
import { init, check, seedAccounts } from './data.mjs'
import { createModel } from './model.mjs'
import survey from './survey.mjs'
import community from './community.mjs'
import sand from './sand.mjs'
import chat from './chat.mjs'
import studio from './studio.mjs'
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const all = ['employee', 'union', 'care', 'leader']
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status })
}
const random = () => randomBytes(32).toString('hex')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
}
function staticFile(res, path) {
  const file = resolve(
    root,
    ['/', '/admin', '/admin/', '/employee'].includes(path) ? 'index.html' : '.' + path,
  )
  if (!file.startsWith(root) || !mime[extname(file)] || !existsSync(file)) fail(404, '页面不存在或尚未构建')
  res.setHeader('Content-Type', mime[extname(file)])
  res.setHeader(
    'Cache-Control',
    file.includes(sep + 'assets' + sep) ? 'public,max-age=31536000,immutable' : 'no-cache',
  )
  res.end(readFileSync(file))
}
async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, '需要 JSON 请求')
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    if ((size += chunk.length) > 4 * 1024 * 1024) fail(413, '内容过大，请精简')
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    fail(400, '数据格式不正确')
  }
  if (!data || Array.isArray(data) || typeof data !== 'object') fail(400, '请求格式错误')
  return data
}
export function createApp(options = {}) {
  const {
    dataDir = process.env.XY_DATA || resolve('.local'),
    demo = process.env.XY_MODE !== 'pilot',
    empty = false,
  } = options
  const ctx = init(dataDir, demo)
  const { db, digest, audit, tx } = ctx
  const routes = [],
    modules = {},
    locks = new Map(),
    limits = new Map()
  function route(method) {
    return (path, roles, fn) => {
      const re = new RegExp('^/api' + path.replace(/:([A-Za-z0-9_]+)/g, '(?<$1>[^/]+)') + '$')
      routes.push({ method, re, roles, fn })
    }
  }
  const get = route('GET'),
    post = route('POST')
  Object.assign(ctx, {
    get,
    post,
    modules,
    fail,
    approvedSupport,
    slides,
    nodemailer,
    ai: createModel({ ...options, fail }),
  })
  tx(() => {
    const fresh = demo && !db.prepare("SELECT 1 FROM meta WHERE k='seed'").get()
    if (fresh) seedAccounts(db)
    for (const [name, register] of Object.entries({ survey, community, sand, chat, studio }))
      modules[name] = register(ctx) || {}
    if (fresh) {
      if (!empty) for (const m of Object.values(modules)) m.seed?.()
      db.exec("INSERT INTO meta VALUES('seed','1')")
    }
  })
  const cookie = (v, age) =>
    'xy=' + v + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age + (!demo ? '; Secure' : '')
  const select = 'SELECT id,name,role,dept,job FROM users WHERE active=1 AND id=?'
  get('/session', null, ({ user, session }) => ({
    user,
    csrf: session?.csrf,
    demo,
    departments: ctx.departments,
  }))
  post('/login', null, ({ body, res, sid }) => {
    const { id, password } = body
    if (typeof id !== 'string' || typeof password !== 'string' || password.length > 256 || id.length > 64)
      fail(400, '请提供账号和密码')
    const key = digest(id)
    let item = limits.get(key)
    if (!item || item.until < Date.now()) {
      item = { count: 0, until: Date.now() + 60000 }
      limits.set(key, item)
    }
    if (++item.count > 8) fail(429, '尝试过多，请一分钟后重试')
    const account = db.prepare('SELECT hash FROM users WHERE id=? AND active=1').get(id)
    if (!check(password, account?.hash || '0'.repeat(32) + ':' + '0'.repeat(64)) || !account)
      fail(401, '账号或密码不正确')
    limits.delete(key)
    const token = random(),
      csrf = random(),
      age = demo ? 28800 : 3600
    db.prepare('DELETE FROM sessions WHERE token=?').run(sid)
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(digest(token), id, csrf, Date.now() + age * 1000)
    res.setHeader('set-cookie', cookie(token, age))
    audit(id, 'auth.login')
    return { user: db.prepare(select).get(id), csrf, demo, departments: ctx.departments }
  })
  post('/logout', all, ({ sid, res }) => {
    db.prepare('DELETE FROM sessions WHERE token=?').run(sid)
    res.setHeader('set-cookie', cookie('', 0))
    return { ok: true }
  })
  get('/inbox', all, ({ user }) => ({
    items: db
      .prepare(
        'SELECT id,title,body,route,time,seen FROM inbox WHERE uid=? ORDER BY time DESC,id DESC LIMIT 100',
      )
      .all(user.id),
  }))
  post('/inbox/seen', all, ({ user, body }) => {
    db.prepare('UPDATE inbox SET seen=1 WHERE uid=? AND (?=0 OR id=?)').run(user.id, +body.id, +body.id)
    return { ok: true }
  })
  get('/overview', ['employee', 'union'], ({ user }) => ({
    calendar: modules.community.calendar?.(user) || [],
    ...(user.role === 'employee'
      ? { recent: modules.sand.recent?.(user), learning: modules.studio.recent?.(user) }
      : modules.studio.stats?.(user)),
  }))
  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' blob:; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const { pathname: path, searchParams } = new URL(req.url, 'http://localhost')
    const origin = req.headers.origin
    if (origin && new URL(origin).host !== req.headers.host) fail(403, '请使用本站页面')
    if (demo && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) fail(403, '演示版仅限本机')
    if (!path.startsWith('/api/') && req.method === 'GET') return staticFile(res, path)
    const rule = routes.find((t) => t.method === req.method && t.re.test(path))
    if (!rule) fail(404, '未找到请求')
    const sid = digest(req.headers.cookie?.match(/(?:^|; )xy=([a-f0-9]{64})/)?.[1] || '')
    const session = db
      .prepare('SELECT uid,csrf FROM sessions WHERE token=? AND expires>?')
      .get(sid, Date.now())
    const user = session ? db.prepare(select).get(session.uid) || null : null
    if (rule.roles && req.headers['x-session-check'] && req.headers['x-session-check'] !== session?.csrf)
      fail(401, '此浏览器已切换账号，请重新登录')
    if (rule.roles && !user) fail(401, '请重新登录')
    if (rule.roles && !rule.roles.includes(user.role)) fail(403, '当前身份不能访问此内容')
    const write = req.method === 'POST'
    if (rule.roles && write && req.headers['x-csrf-token'] !== session.csrf)
      fail(403, '登录状态已改变，请刷新')
    const body = write ? await readBody(req) : {}
    const controller = new AbortController()
    res.once('close', () => {
      if (!res.writableEnded) controller.abort()
    })
    const run = () =>
      rule.fn({
        user,
        body,
        params: rule.re.exec(path).groups || {},
        query: Object.fromEntries(searchParams),
        signal: controller.signal,
        res,
        req,
        sid,
        session,
      })
    const id = req.headers['idempotency-key']
    let result
    if (write && user && id && path !== '/login' && path !== '/logout') {
      const key = digest(sid + ':' + path + ':' + id)
      const fp = digest(JSON.stringify(body))
      if (locks.has(key)) {
        if (fp !== locks.get(key).fp) fail(409, '请求标识已使用')
        fail(409, '已收到此请求，请刷新查看')
      }
      locks.set(key, { fp, until: Date.now() + 120000 })
      try {
        result = await run()
      } catch (e) {
        locks.delete(key)
        throw e
      }
    } else result = await run()
    if (!res.writableEnded && !res.destroyed) res.end(JSON.stringify(result ?? { ok: true }))
  }
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      const status = Number.isInteger(e.status) && e.status >= 400 && e.status < 600 ? e.status : 500
      if (status === 500)
        console.error(
          '内部错误',
          e.code || e.name,
          e.stack
            ?.split('\n')
            .find((s) => s.includes('file:///'))
            ?.trim(),
        )
      if (!res.destroyed && !res.writableEnded) {
        res.statusCode = status
        res.end(JSON.stringify({ error: status === 500 ? '处理失败，请稍后重试' : e.message }))
      }
    })
  })
  function tick() {
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    for (const map of [limits, locks]) for (const [k, v] of map) if (v.until < Date.now()) map.delete(k)
    for (const m of Object.values(modules)) m.tick?.()
  }
  tick()
  const timer = setInterval(() => {
    try {
      tick()
    } catch {
      console.error('定时检查失败，将自动重试')
    }
  }, 30000)
  timer.unref()
  return {
    db,
    ctx,
    modules,
    tick,
    listen: (port = 0) =>
      new Promise((ok, no) => {
        server.once('error', no)
        server.listen(port, '127.0.0.1', () => ok('http://127.0.0.1:' + server.address().port))
      }),
    async close() {
      clearInterval(timer)
      await new Promise((ok) => server.close(ok))
      db.close()
    },
  }
}
