import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.mjs'
import { quarter } from '../server/survey.mjs'
import { approvedSupport } from '../server/survey-policy.mjs'
import { library } from '../server/survey-catalog.mjs'

test('关爱 · 未配置、未审批、过期、版本变化的规则不触发员工私下邀请', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'xy-survey-policy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test-policy.json')
  const form = library[0]
  const now = Date.now()
  const fixture = {
    template: form.id,
    version: form.version,
    minTotal: 7,
    reviewRef: 'TEST-ONLY',
    approver: 'TEST',
    reviewed: new Date(now - 1000).toISOString(),
    expires: new Date(now + 10000).toISOString(),
    status: 'approved',
  }
  assert.equal(approvedSupport('')(form, 8, now), null)
  writeFileSync(file, JSON.stringify({ ...fixture, status: 'pending' }))
  assert.throws(() => approvedSupport(file), /审核/)
  writeFileSync(file, JSON.stringify(fixture))
  const match = approvedSupport(file)
  assert.equal(match(form, 8, now, now).reference, 'TEST-ONLY')
  assert.equal(match(form, 6, now, now), null)
  assert.equal(match(form, 8, now, now + 10000), null)
  assert.equal(match({ ...form, version: 'changed' }, 8, now, now), null)
})

async function start(t, empty = false) {
  const dataDir = mkdtempSync(join(tmpdir(), 'xy-survey-test-'))
  let app = createApp({ dataDir, demo: true, empty })
  let base = await app.listen(0)
  t.after(async () => {
    await app.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  const clients = new Map()
  async function login(id) {
    if (clients.has(id)) return clients.get(id)
    const response = await fetch(base + '/api/login', {
      method: 'POST',
      body: JSON.stringify({ id, password: 'Island!2026' }),
      headers: { 'Content-Type': 'application/json' },
    })
    assert.equal(response.status, 200)
    const { csrf } = await response.json()
    const cookie = response.headers.get('set-cookie').split(';')[0]
    async function request(path, body, expected = 200) {
      const response = await fetch(base + '/api' + path, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: { cookie, 'x-csrf-token': csrf, 'Content-Type': 'application/json' },
      })
      const json = await response.json()
      assert.equal(
        response.status,
        expected,
        `${path} expected ${expected}, got ${response.status} ${json.error || ''}`,
      )
      return json
    }
    clients.set(id, request)
    return request
  }
  return {
    get app() {
      return app
    },
    login,
    async restart() {
      await app.close()
      app = createApp({ dataDir, demo: true })
      base = await app.listen(0)
    },
  }
}

test('问卷 · 定向、冻结版本、进度冲突、重复提交与部门门槛', async (t) => {
  const { app, login } = await start(t, true)
  const [u, e1, e2, l1, l2, c1] = await Promise.all(['u01', 'e01', 'e02', 'l01', 'l02', 'c01'].map(login))
  const list = await u('/survey/list')
  assert.equal(list.library.length, 28)
  assert.equal(list.pending.length, 4)
  assert.equal(list.batches.length, 0)
  const depts = list.departments.slice(0, 2)
  const publish = { depts, ends: Date.now() + 86400000, periods: 1, confirm: true }
  await u('/survey/publish', { ...publish, template: list.pending[0].id }, 400)
  await e1('/survey/entry', { template: list.pending[2].id, answers: [0, 0, 0] }, 400)
  const draft = await u('/survey/drafts', {
    title: '试行夜班接力',
    purpose: '对比班次需求',
    questions: ['换班余量', '同伴支持', '路线规划'],
    tip: '商量换班',
    group: '轮班演练',
  })
  const { ids } = await u('/survey/publish', { ...publish, draft: draft.id, rev: 1 })
  await u('/survey/publish', { ...publish, draft: draft.id, rev: 1 }, 409)
  await u('/survey/drafts', { ...draft, questions: ['变更后', '值守帮助'] })
  await u('/survey/publish', { ...publish, draft: draft.id, rev: 1 }, 409)
  const requested = await e1('/survey/list')
  assert.deepEqual(requested.invitations[0].data.questions, draft.questions)
  const outside = await login('e25')
  assert.equal((await outside('/survey/list')).invitations.length, 0)
  await outside('/survey/entry', { batch: ids[0], answers: [1, 0, 1] }, 404)
  await e1('/survey/entry', { batch: ids[1], answers: [1, 0, 1] }, 404)
  const saved = await e1('/survey/entry', { batch: ids[0], answers: [2, null, 1] })
  assert.equal(saved.score, null)
  await e1('/survey/entry', { id: saved.id, answers: [1, 1, 1], rev: 0 }, 409)
  const body = { id: saved.id, answers: [3, 1, 2], rev: 1, submit: true, confirm: true }
  await e1('/survey/entry', { ...body, confirm: false }, 400)
  const [a, b] = await Promise.all([e1('/survey/entry', body), e1('/survey/entry', body)])
  assert.equal(a.score, 6)
  assert.equal(a.id, b.id)
  assert.equal(b.rev, 2)
  await e2('/survey/entry/' + a.id, undefined, 404)
  for (const client of [l1, l2, u, c1]) await client('/survey/entry/' + a.id, undefined, 403)
  for (const n of [2, 3, 4, 5, 13, 14, 15, 16]) {
    const e = await login('e' + String(n).padStart(2, '0'))
    await e('/survey/entry', { batch: ids[+(n > 12)], answers: [3, 1, 2], submit: true, confirm: true })
  }
  assert.equal(app.db.prepare('SELECT count(*) n FROM sv_entries WHERE batch=?').get(ids[0]).n, 5)
  const encrypted = app.db.prepare('SELECT answers,owner FROM sv_entries WHERE id=?').get(saved.id)
  assert.notEqual(encrypted.owner, 'e01')
  assert(!encrypted.answers.includes('[3,1,2]'))
  await u('/survey/report/' + ids[0], undefined, 404)
  assert.equal((await l1('/survey/list')).batches.length, 0)
  for (const x of (await u('/survey/list')).batches) assert(!('n' in x))
  app.db.prepare('UPDATE sv_batches SET ends=?').run(Date.now() - 1)
  app.tick()
  app.tick()
  const report = await l1('/survey/report/' + ids[0])
  assert.equal(report.n, 5)
  assert.equal(report.avg, 2)
  assert.deepEqual(report.means, [3, 1, 2])
  assert.equal(JSON.stringify(report).includes('"e01"'), false)
  await l2('/survey/report/' + ids[0], undefined, 404)
  await l2('/survey/report/' + ids[1], undefined, 404)
  await u('/survey/report/' + ids[1], undefined, 404)
  const suppressed = (await u('/survey/list')).batches.find((x) => x.id === ids[1])
  assert.equal(suppressed.state, '已保护')
  assert.equal('n' in suppressed, false)
  assert.equal((await l1('/inbox')).items.length, 1)
  assert.equal((await l2('/inbox')).items.length, 0)
  assert.equal((await u('/inbox')).items.length, 1)
  const action = {
    batch: ids[0],
    owner: 'l01',
    title: '试行轮班',
    metric: '统计覆盖班次',
    due: Date.now() + 86400000,
  }
  await u('/survey/actions', { ...action, owner: 'l02' }, 400)
  const item = await u('/survey/actions', action)
  await l2('/survey/review/' + item.id, { review: '越权' }, 404)
  await l1('/survey/review/' + item.id, { review: '已覆盖两个班次' })
  assert.equal((await u('/survey/report/' + ids[0])).actions[0].review, '已覆盖两个班次')
})

test('问卷 · 跨季度补排、停机过期与重启去重', async (t) => {
  const env = await start(t, true)
  const u = await env.login('u01'),
    e = await env.login('e01')
  const list = await u('/survey/list')
  const result = await u('/survey/publish', {
    template: list.library[2].id,
    depts: [list.departments[0]],
    ends: Date.now() + 86400000,
    periods: 4,
    confirm: true,
  })
  const rows = env.app.db
    .prepare('SELECT period,starts,ends FROM sv_batches WHERE schedule=? ORDER BY starts')
    .all(result.schedule)
  assert.deepEqual(
    rows.map((r) => r.period),
    [0, 1, 2, 3].map((i) => quarter(Date.now(), i).label),
  )
  assert.equal((await e('/inbox')).items.length, 1)
  // Isolate a missed window and an ongoing one without changing the operating system's clock.
  const { db } = env.app
  const at = Date.now()
  db.prepare('UPDATE sv_batches SET starts=?,ends=? WHERE id IN (?,?)').run(
    at - 3000,
    at - 1000,
    ...result.ids.slice(0, 2),
  )
  db.prepare('UPDATE sv_batches SET starts=?,ends=? WHERE id=?').run(at - 1000, at + 86400000, result.ids[2])
  await env.restart()
  env.app.tick()
  assert.equal((await e('/inbox')).items.length, 2)
  assert.deepEqual(
    (await e('/survey/list')).invitations.map((v) => v.id),
    [result.ids[2]],
  )
  const states = (await u('/survey/list')).batches.map((b) => b.state).sort()
  assert.deepEqual(states, ['已保护', '已保护', '收集中', '已安排'].sort())
  await env.restart()
  assert.equal((await e('/inbox')).items.length, 2)
})

test('关爱 · 明确授权、专员隔离、预约改约、撤回长轮询、到期、日志最小化', async (t) => {
  const { app, login } = await start(t)
  const [u, e, e2, c, c2, l] = await Promise.all(['u01', 'e01', 'e02', 'c01', 'c02', 'l01'].map(login))
  const list = await u('/survey/list')
  assert.equal(list.batches.filter((x) => x.n).length, 9)
  const testReport = await l(
    '/survey/report/' + list.batches.find((b) => b.dept === list.departments[0] && b.n).id,
  )
  assert.equal(testReport.trend.length, 2)
  const contact = '模拟分机-PRIVATE-4242'
  const form = { recipient: 'c01', contact, purpose: '希望安排专业转介', consent: true, days: 3 }
  await e('/survey/care/request', { ...form, consent: false }, 400)
  await e('/survey/care/request', { ...form, recipient: 'u01' }, 400)
  const { id } = await e('/survey/care/request', form)
  await e('/survey/care/request', form, 409)
  const read = '/survey/care/detail/' + id,
    write = '/survey/care/change/' + id
  for (const other of [e2, c2]) await other(read, undefined, 404)
  for (const other of [u, l]) await other(read, undefined, 403)
  assert.equal((await c(read)).details.contact, contact)
  await c(write, { action: 'accept', rev: 1 })
  await c(write, { action: 'book', when: Date.now() + 4 * 86400000, note: '模拟地点', rev: 2 }, 400)
  await c(write, { action: 'book', when: Date.now() + 3600000, note: '模拟地点', rev: 2 })
  await e(write, { action: 'move', when: Date.now() + 4800000, rev: 3 })
  await c(write, { action: 'book', when: Date.now() + 4800000, note: '新时间', rev: 4 })
  await e(write, { action: 'confirm', rev: 5 })
  await c(write, { action: 'refer', note: '模拟人工转介', rev: 6 })
  const watch = c('/survey/care/watch/' + id + '?rev=7')
  await new Promise((resolve) => setTimeout(resolve, 40))
  await e(write, { action: 'revoke' })
  assert.equal((await watch).changed, true)
  await c(read, undefined, 404)
  await c(write, { action: 'book', rev: 7 }, 404)
  assert.equal((await e(read)).details, null)
  assert.equal(app.db.prepare('SELECT details FROM sv_care WHERE id=?').get(id).details, null)
  const next = await e('/survey/care/request', { ...form, purpose: '希望专员联系我' })
  await c('/survey/care/change/' + next.id, { action: 'accept', rev: 1 })
  await c('/survey/care/change/' + next.id, { action: 'refer', rev: 2, note: '越权转介' }, 403)
  app.db.prepare('UPDATE sv_care SET expires=0 WHERE id=?').run(next.id)
  await c('/survey/care/detail/' + next.id, undefined, 404)
  app.tick()
  assert.equal((await e('/survey/care/detail/' + next.id)).state, '已到期')
  const last = await e('/survey/care/request', form)
  await c('/survey/care/change/' + last.id, { action: 'accept', rev: 1 })
  await c('/survey/care/change/' + last.id, { action: 'close', rev: 2 })
  await c('/survey/care/detail/' + last.id, undefined, 404)
  const log =
    JSON.stringify(app.db.prepare('SELECT * FROM audit_log').all()) +
    JSON.stringify(app.db.prepare('SELECT * FROM inbox').all())
  for (const secret of [contact, form.purpose, '模拟人工转介', '模拟地点']) assert(!log.includes(secret))
})
