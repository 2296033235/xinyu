import { randomBytes, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const origin = 'https://2296033235.github.io'
const api = 'https://xinyu-demo.2296033235.workers.dev/api'
const key = () => randomBytes(32).toString('hex')
const room = key()
async function request(path, body, headers, status = 200, allowed = origin) {
  const r = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...headers,
      Origin: allowed,
      ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}),
    },
    body: body && JSON.stringify(body),
  })
  const data = await r.text()
  if (r.status !== status)
    throw Error(
      path + ' expected ' + status + ' received ' + r.status + ' ' + (r.ok ? '' : data.slice(0, 120)),
    )
  if (allowed !== origin) return
  assert.equal(r.headers.get('access-control-allow-origin'), origin)
  assert.equal(r.headers.get('cache-control'), 'no-store')
  return JSON.parse(data)
}
async function login(id, space = room) {
  const { session, user } = await request('/login', { id, password: 'Island!2026' }, { 'x-xy-room': space })
  assert.equal(user.id, id)
  return (p, b, s = 200, ai = false) =>
    request(
      p,
      b,
      { 'x-xy-room': space, 'x-xy-session': session, ...(ai ? { 'x-xy-ai': 'fictional-v1' } : {}) },
      s,
    )
}
await request('/session', null, {}, 403, 'https://invalid.example')
const [e, u, c, l, other] = await Promise.all([
  login('e01'),
  login('u01'),
  login('c01'),
  login('l02'),
  login('u01', key()),
])
const [before, detached] = await Promise.all([u('/overview'), other('/overview')])
console.log(
  'Isolated seeded counts',
  before.survey.reportCount,
  before.community.wishes,
  before.courses.released,
)
const label = '希望有一次午后散步 ' + randomUUID().slice(0, 5)
const { id } = await e('/community/note', { body: label })
const post = (await u('/community/list')).wishes.find((item) => item.id === id)
assert.equal(post.body, label)
assert(!JSON.stringify(post).includes('e01'))
assert.equal(
  (await other('/community/list')).wishes.some((item) => item.id === id),
  false,
)
await u('/community/reply', { id, state: '已回应', reply: '已纳入下周的安排。' })
assert.equal((await e('/community/list')).wishes.find((item) => item.id === id).state, '已回应')
await u('/chat', null, 403)
await c('/studio', null, 403)
await l('/community/list', null, 403)
await e('/chat/send', { mode: 'listen', text: '虚构场景，接完电话很烦。' }, 428)
console.log('Independent role sessions, round-trip, room isolation and AI consent passed.')
if (process.argv.includes('--ai')) {
  for (const [path, body, actor] of [
    [
      '/chat/send',
      { text: '虚构案例：夜班最后一通电话，客户说要投诉我，心里有点委屈。', mode: 'listen', temporary: true },
      e,
    ],
    [
      '/chat/send',
      {
        text: '虚构案例：夜班最后一通电话，客户说要投诉我。我想请班长陪我复听，该怎么开口？',
        mode: 'plan',
        temporary: true,
      },
      e,
    ],
    ['/sand/invite', { consent: true, changes: ['木桥从中央移到右侧'], note: '只是为了好看。' }, e],
    ['/studio/ask', { prompt: '请为装维同事拟定一场17人35分钟的团辅活动' }, u],
    ['/studio/ask', { prompt: '为网络运维写一门夜班交接微课' }, u],
  ]) {
    const r = await actor(path, body, 200, true)
    console.log(path, r.reply || r.answer || r.doc?.title || r.tool)
    if (path === '/chat/send') assert.ok(r.reply?.length)
    if (path === '/studio/ask') assert.ok(r.doc?.title)
  }
}
