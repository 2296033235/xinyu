import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './harness.mjs'
import { createApp } from '../server/app.mjs'
import { parseSchedule } from '../server/time.mjs'
import { examples } from '../server/curriculum.mjs'
test('隐私、临时对话、紧急路径、断连、跨账号与幂等保护', async (t) => {
  const { app, login } = await fixture({ ollama: 'http://127.0.0.1:1' })
  t.after(() => app.close())
  const e = await login('e01'),
    peer = await login('e02'),
    u = await login('u01')
  const token = '虚构的偏好-6534'
  const m = await e('/chat/memory', { content: token })
  assert.equal(m.memory[0].content, token)
  assert.equal((await peer('/chat')).memory.length, 0)
  assert.ok(!JSON.stringify(app.db.prepare('SELECT * FROM diary').all()).includes(token))
  await u('/chat', undefined, 403)
  await e('/studio', undefined, 403)
  const id = m.memory[0].id
  await peer('/chat/memory', { id, remove: true }, 404)
  await e('/chat/memory', { id, content: '纠正后的偏好' })
  await e('/chat/memory', { id, remove: true })
  assert.equal((await e('/chat')).memory.length, 0)
  const r = await e('/chat/send', { text: '虚构危机场景，我想伤害我自己' })
  assert.ok(r.urgent && r.reply.includes('120'))
  const fail = await e('/chat/send', { text: '虚构的倾诉内容', temporary: true }, 503)
  assert.match(fail.error, /模型/)
  assert.deepEqual((await e('/chat')).turns, [])
  const h = { 'idempotency-key': 'mood-try' }
  await e('/mood', { mood: '平静' }, 200, h)
  await e('/mood', { mood: '平静' }, 409, h)
  await e('/mood', { mood: '平静' }, 403, { 'x-csrf-token': 'wrong' })
  assert.equal((await e('/mood')).items.length, 1)
  assert.equal((await peer('/mood')).items.length, 0)
  assert.ok(!JSON.stringify(app.db.prepare('SELECT * FROM audit_log').all()).includes(token))
})
test('课程编辑、导出、审核人分离、定向发布及逐步学习反馈', async (t) => {
  const { app, login } = await fixture({ empty: true })
  t.after(() => app.close())
  const u = await login('u01'),
    v = await login('u02'),
    e = await login('e01'),
    other = await login('e13')
  const doc = { ...examples[0], title: '练习复听 ' + Date.now() }
  const { id } = await u('/studio/save', { doc, dept: '客户服务部' })
  doc.body += ' 测试修改'
  await u('/studio/save', { doc, dept: '客户服务部', id, rev: 1 })
  const { data } = await u('/studio/export', { doc })
  assert.equal(Buffer.from(data, 'base64').toString('ascii', 0, 2), 'PK')
  const path = '/studio/' + id + '/action'
  await u(path, { next: '已发布', rev: 2 }, 403)
  await u(path, { next: '待审核', rev: 2 })
  await u(path, { next: '已审核', rev: 3, note: '自审' }, 403)
  await v(path, { next: '已审核', rev: 3, note: '虚构复核' })
  await u(path, { next: '已发布', rev: 4 })
  assert.equal((await e('/learn')).items[0].doc.body, doc.body)
  assert.equal((await other('/learn')).items.length, 0)
  await other('/learn/' + id, { step: 1 }, 404)
  await e('/learn/' + id, { step: 3, helpful: 1 }, 409)
  await e('/learn/' + id, { step: 1 })
  assert.equal((await e('/overview')).learning.title, doc.title)
  await e('/learn/' + id, { step: 2, answer: 'bad' })
  await e('/learn/' + id, { step: 3, helpful: 1 })
  const stats = (await u('/studio')).items[0]
  assert.equal(stats.completed, 1)
  assert.equal(stats.useful, null)
  const event = await u('/studio/event', {
    title: '下班的35分钟',
    description: '虚构演示',
    capacity: 17,
    minutes: 35,
    dept: '全公司',
  })
  assert.equal(event.stage, '草稿')
  assert.equal((await u('/overview')).community.drafts, 1)
})
test('北京时间、计划跨重启、演练失败重试没有重复站内信', async (t) => {
  assert.equal(parseSchedule('周五下午三点推送', Date.parse('2026-12-24T06:30:00Z')), '2026-12-25T15:00')
  const { app, login, dir } = await fixture({ empty: true })
  const u = await login('u01')
  const { id } = await u('/calendar/create', {
    title: '安静散步',
    body: '请自愿参加',
    at: Date.now() + 3600000,
    dept: '客户服务部',
    channel: '故障演练',
  })
  app.db.prepare('UPDATE schedules SET at=? WHERE id=?').run(Date.now() - 10, id)
  await app.close()
  const next = await fixture({ dataDir: dir })
  t.after(() => next.app.close())
  const admin = await next.login('u01'),
    employee = await next.login('e01'),
    other = await next.login('e13')
  assert.equal((await admin('/calendar')).plans[0].failed, 12)
  await admin('/calendar/' + id + '/retry', {})
  await admin('/calendar/' + id + '/retry', {}, 409)
  next.app.tick()
  assert.equal((await admin('/calendar')).plans[0].sent, 12)
  assert.equal((await employee('/inbox')).items.length, 1)
  assert.equal((await other('/inbox')).items.length, 0)
})
