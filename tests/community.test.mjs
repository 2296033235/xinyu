import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { createApp } from '../server/app.mjs'

async function setup(t, empty = true) {
  const dir = mkdtempSync(join(tmpdir(), 'xy-community-'))
  const app = createApp({ dataDir: dir, demo: true, empty })
  const base = await app.listen(0)
  t.after(async () => {
    await app.close()
    const target = realpathSync(dir)
    if (dirname(target) === realpathSync(tmpdir()) && basename(target).startsWith('xy-community-'))
      rmSync(target, { recursive: true })
  })
  const signin = async (id) => {
    const response = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, password: 'Island!2026' }),
    })
    assert.equal(response.status, 200)
    const { csrf } = await response.json()
    const headers = {
      cookie: response.headers.get('set-cookie').split(';')[0],
      'content-type': 'application/json',
      'x-csrf-token': csrf,
    }
    return async (path = 'list', body, status = 200, key = '') => {
      const endpoint = path.startsWith('/') ? path : '/community/' + path
      const response = await fetch(base + '/api' + endpoint, {
        method: body ? 'POST' : 'GET',
        headers: key ? { ...headers, 'Idempotency-Key': key } : headers,
        body: JSON.stringify(body),
      })
      const result = await response.json()
      assert.equal(response.status, status, endpoint + ' ' + (result.error || response.status))
      return result
    }
  }
  return { app, signin }
}

const options = {
  title: '临时改到傍晚，想先体验哪种活动？',
  options: ['十五分钟安静阅读', '做一盏小夜灯', '慢走'],
  multi: true,
  named: false,
  visibility: '仅投票人',
  dept: '客户服务部',
}
const submitted = () => ({ ...options, ends: Date.now() + 86400_000 })
const draft = () => ({
  title: '傍晚阅读一刻钟',
  capacity: 1,
  minutes: 15,
  place: '图书角',
  description: '带一本喜欢的书，翻到任意一页，共同安静阅读。',
  starts: Date.now() + 86400_000,
  dept: '客户服务部',
})

test('社区 · 真实独立会话，匿名心愿、举报处置和跨账号删除防护', async (t) => {
  const { app, signin } = await setup(t)
  const [a, b, u, l, c] = await Promise.all(['e01', 'e02', 'u01', 'l01', 'c01'].map(signin))
  assert.equal((await a()).wishes.length, 0)
  await l('list', undefined, 403)
  await c('list', undefined, 403)
  await a('note', { body: '工号 １２３４５６７' }, 400)
  const { id } = await a('note', { body: '希望夜班结束也能有热水。' }, 200, 'once')
  await a('note', { body: '希望夜班结束也能有热水。' }, 409, 'once')
  await b('delete', { id }, 403)
  await b('like', { id, like: true })
  await b('like', { id, like: true })
  assert.equal((await a()).wishes[0].likes, 1)
  await b('like', { id, like: false })
  assert.equal((await a()).wishes[0].likes, 0)
  const n = await b('note', { parent: id, body: '希望提供热水壶。' })
  await a('delete', n, 403)
  await a('flag', { ...n, reason: '其他不当内容' })
  await a('flag', { ...n, reason: '其他不当内容' }, 409)
  const out = await u()
  assert.equal(out.flags.length, 1)
  assert.doesNotMatch(JSON.stringify(out), /林夏|景明|"e01"|"e02"|proof|owner|employee/)
  assert.equal((await b()).flags.length, 0)
  await u('moderate', { ids: [out.flags[0].id], action: '移除' })
  const clean = await a()
  assert.equal(clean.wishes[0].comments.length, 0)
  assert.equal(clean.wishes[0].mine, true)
  await a('reply', { id, state: '已落实', reply: '冒用身份' }, 403)
  await u('reply', { id, state: '办理中', reply: '周五试点热水机。' })
  assert.equal((await a()).wishes[0].reply, '周五试点热水机。')
  await a('delete', { id })
  assert.deepEqual((await u()).wishes, [])
  assert.equal(app.db.prepare("SELECT COUNT(*) n FROM cm_notes WHERE body!='' OR owner!=''").get().n, 0)
  assert.equal(
    app.db
      .prepare(
        "SELECT COUNT(*) n FROM audit_log WHERE action IN ('community.note','community.flag','community.like','community.delete') AND who IS NOT NULL",
      )
      .get().n,
    0,
  )
})

test('社区 · 匿名/实名投票、定向范围、结果可见性及重复投票', async (t) => {
  const { app, signin } = await setup(t)
  const [a, b, u, x] = await Promise.all(['e01', 'e02', 'u01', 'e13'].map(signin))
  const { id } = await u('poll', submitted())
  assert.equal((await x()).polls.length, 0)
  await x('vote', { id, choices: [1] }, 404)
  await a('vote', { id, choices: [3] }, 400)
  await a('vote', { id, choices: [1, 1] }, 400)
  await a('vote', { id, choices: [0, 2] })
  await a('vote', { id, choices: [1] }, 409)
  assert.equal((await u()).polls[0].results, null)
  await u('close', { id })
  await b('vote', { id, choices: [1] }, 409)
  assert.equal((await b()).polls[0].results, null)
  assert.deepEqual((await a()).polls[0].results, { counts: [1, 0, 1], total: 1 })
  const { db } = app
  assert.equal(db.prepare('SELECT voter FROM cm_ballots').get().voter, null)
  assert.deepEqual(
    db
      .prepare('PRAGMA table_info(cm_eligibility)')
      .all()
      .map((x) => x.name),
    ['poll', 'proof'],
  )
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='community.vote' AND who IS NOT NULL").get().n,
    0,
  )
  const named = await u('poll', { ...submitted(), multi: false, named: true, visibility: '仅工会' })
  await a('vote', { ...named, choices: [0] }, 400)
  await a('vote', { ...named, choices: [0, 1], confirm: true }, 400)
  await a('vote', { ...named, choices: [1], confirm: true })
  await u('close', named)
  assert.equal((await a()).polls[0].results, null)
  assert.deepEqual((await u()).polls[0].results.voters, [{ name: '林夏', choices: [1] }])
})

test('社区 · 心愿、投票、活动、并发抢位及递补、签到、匿名反馈和原心愿复盘', async (t) => {
  const { app, signin } = await setup(t)
  const [a, b, z, u, x] = await Promise.all(['e01', 'e02', 'e03', 'u01', 'e13'].map(signin))
  const { id: note } = await a('note', { body: '傍晚想找个地方看书。' })
  const { id: poll } = await u('poll', { ...submitted(), note })
  await a('vote', { id: poll, choices: [0] })
  await u('close', { id: poll })
  const input = { ...draft(), poll, choice: 0 }
  await u('event', { ...input, choice: 1 }, 400)
  const { id } = await u('event', input)
  await u('event', input, 409)
  assert.equal((await a()).events.length, 0)
  const stage = (stage, version, extra = {}, status) => u('stage', { id, version, stage, ...extra }, status)
  await stage('报名中', 1, {}, 400)
  await stage('待审核', 1)
  await stage('报名中', 1, {}, 409)
  await stage('报名中', 2)
  await x('signup', { id }, 404)
  assert.equal((await x()).events.length, 0)
  await a('edit', { id, version: 3, ...input }, 403)
  const results = await Promise.all([a('signup', { id }), b('signup', { id })])
  assert.deepEqual(results.map((x) => x.status).sort(), ['候补中', '已报名'].sort())
  const [winner, waiting] = results[0].status === '已报名' ? [a, b] : [b, a]
  await winner('signup', { id }, 409)
  await z('signup', { id })
  assert.equal((await z()).events[0].position, 2)
  assert.equal((await u()).events[0].signed, 1)
  await winner('withdraw', { id })
  assert.equal((await waiting()).events[0].mine, '已报名')
  assert.equal((await z()).events[0].position, 1)
  assert.ok((await waiting('/inbox')).items.some((x) => x.title.includes('候补已转')))
  await u('edit', { ...input, id, version: 3, place: '临时阅览室' })
  assert.ok((await z('/inbox')).items.some((x) => x.title.includes('变更')))
  await stage('签到中', 4)
  const code = (await u()).events[0].code
  assert.equal((await waiting()).events[0].code, undefined)
  await z('checkin', { id, code }, 409)
  await waiting('checkin', { id, code: '000000' }, 400)
  await waiting('checkin', { id, code })
  await stage('已结束', 5)
  await z('feedback', { id, stars: 4 }, 409)
  await waiting('feedback', { id, stars: 5, body: '以后想再多留五分钟。' })
  await waiting('feedback', { id, stars: 3 }, 409)
  assert.deepEqual((await u()).events[0].feedback, { mean: null, total: 1, notes: [] })
  await stage('已复盘', 6, { summary: '下次增设周五晚场。' })
  const final = await a()
  assert.equal(final.wishes[0].state, '已落实')
  assert.equal(final.polls[0].note, final.wishes[0].id)
  assert.equal(final.events[0].poll, final.polls[0].id)
  assert.equal(final.events[0].summary, '下次增设周五晚场。')
  assert.doesNotMatch(JSON.stringify((await u()).events), /五分钟|林夏|景明|"e01"|"e02"/)
  const stats = app.modules.community.summary({ role: 'union' })
  assert.deepEqual(
    [stats.wishes, stats.events, stats.registrations, stats.attended, stats.feedback],
    [1, 1, 1, 1, 1],
  )
  const copy = draft()
  app.modules.community.draft({ role: 'union', id: 'u01' }, copy)
  assert.equal((await u()).events[0].stage, '草稿')
  assert.equal((await a()).events.length, 1)
  assert.throws(() => app.modules.community.draft({ role: 'employee', id: 'e01' }, copy))
})

test('社区 · 演示数据重算，达到反馈门槛方可看评分，取消活动释放名额', async (t) => {
  const { signin } = await setup(t, false)
  const [a, u] = await Promise.all(['e01', 'u01'].map(signin))
  const details = await u()
  const review = details.events.find((e) => e.stage === '已复盘')
  assert.deepEqual([review.feedback.total, review.feedback.mean, review.feedback.notes.length], [8, 4.6, 5])
  assert.equal((await a()).events.find((e) => e.id === review.id).feedback, undefined)
  const event = details.events.find((e) => e.stage === '报名中')
  await a('signup', { id: event.id })
  await u('stage', { id: event.id, version: event.version, stage: '已取消' })
  const cancelled = (await a()).events.find((e) => e.id === event.id)
  assert.equal(cancelled.signed, 0)
  assert.equal(cancelled.mine, null)
  await a('signup', { id: event.id }, 409)
  assert.ok((await a('/inbox')).items.some((x) => x.title.includes('已取消')))
})
