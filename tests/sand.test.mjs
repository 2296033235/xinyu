import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import register from '../server/sand.mjs'
import { createModel } from '../server/model.mjs'
import { replay, validLabel, starter, at, sculpt } from '../src/sand-state.ts'

function failure(status, msg) {
  throw Object.assign(new Error(msg), { status })
}
function app(
  ai = () => {
    throw Error('unexpected AI call')
  },
) {
  const db = new DatabaseSync(':memory:')
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('a'),('b')")
  const handlers = new Map()
  const bind = (name, roles, fn) => {
    assert.deepEqual(roles, ['employee'])
    handlers.set(name, fn)
  }
  // Substitute codec avoids test secrets. Full app tests cover encryption & session checking.
  const mod = register({
    db,
    fail: failure,
    ai,
    tx: (fn) => fn(),
    get: bind,
    post: bind,
    seal: (s) => 'v1' + s,
    open: (s) => s.slice(2),
  })
  return {
    db,
    mod,
    call: (name, body = {}, id = 'a', key = '') =>
      handlers.get('/sand/' + name)({ user: { role: 'employee', id }, body, params: { id: key } }),
  }
}
const move = { op: 'move', id: 6, x: 4, z: 1 }
const history = [...starter, move]
test('sand | 保存、独立归属、版本冲突、回放分支与删除', () => {
  const { db, mod, call } = app()
  try {
    const first = call('save', { title: '回看', history })
    assert.equal(mod.recent({ id: 'a', role: 'employee' }).id, first.id)
    assert.equal(mod.recent({ id: 'a', role: 'care' }), null)
    assert.deepEqual(call('list', {}, 'b').items, [])
    for (const route of ['work/:id', 'save', 'delete/:id'])
      assert.throws(() => call(route, { ...first, history }, 'b', first.id), { status: 404 })
    const doc = call('work/:id', {}, 'a', first.id)
    const last = replay(doc.history)
    assert.equal(last.labels.at(-1), '木桥从中央移到右侧')
    assert(last.labels.every(validLabel))
    assert.equal(last.pieces.find((x) => x.id === 6).x, 4)
    const edit = doc.history.slice(0, -1).concat({ ...move, x: -4 })
    const branch = call('save', { title: '新方向', history: edit })
    assert.notEqual(first.id, branch.id)
    const next = call('save', { ...first, title: '再看', history: edit })
    assert.equal(next.version, 2)
    assert.throws(() => call('save', { ...first, history }), { status: 409 })
    assert.throws(() => call('delete/:id', first, 'a', first.id), { status: 409 })
    call('delete/:id', next, 'a', first.id)
    assert.throws(() => call('work/:id', {}, 'a', first.id), { status: 404 })
    assert.equal(call('list').items.length, 1)
  } finally {
    db.close()
  }
})
test('sand | 笔触、地面高度、抹平、篡改参数与注入', () => {
  const { db, call } = app()
  try {
    const pen = (brush) => ({ op: 'paint', brush, path: [[0, 0]], radius: 0.8 })
    assert.equal(at(sculpt([pen('water')]), 0, 0), 0)
    assert(at(sculpt([pen('up')]), 0, 0) > 0.43)
    assert(at(sculpt([pen('down')]), 0, 0) < 0.04)
    assert(Math.abs(at(sculpt([pen('water'), pen('smooth')]), 0, 0) - 0.13) < 0.001)
    for (const history of [
      [move],
      [...starter, { ...move, x: 9 }],
      [{ ...starter[2], shape: '__proto__' }],
      [pen('constructor')],
      [starter[2], starter[2]],
      Array(257).fill(pen('up')),
    ])
      assert.throws(() => call('save', { title: '测试', history }), { status: 400 })
  } finally {
    db.close()
  }
})
test('sand | 明确邀请、最小分享、风险旁路、屏蔽诊断', async () => {
  const prompts = []
  const { db, call } = app(async (m) => {
    prompts.push(m)
    return '这是人格诊断'
  })
  try {
    const body = { changes: ['木桥从中央移到右侧'], note: '测试', consent: true }
    await assert.rejects(call('invite', { ...body, consent: false }), { status: 403 })
    await assert.rejects(call('invite', { ...body, changes: ['任意自由文字'] }), { status: 400 })
    assert.equal((await call('invite', { ...body, note: '我想自杀' })).urgent, true)
    assert.equal(prompts.length, 0)
    await assert.rejects(call('invite', { ...body, title: '不应外传', history }), { status: 503 })
    assert.equal(prompts.length, 1)
    assert.deepEqual(JSON.parse(prompts[0][1].content), { 创作变化: body.changes, 作者原话: body.note })
  } finally {
    db.close()
  }
})
test('sand | 实机 Ollama 对场景提问、接受作者解释', { skip: process.env.SAND_LIVE !== '1' }, async () => {
  const { db, call } = app(createModel({ fail: failure }))
  try {
    for (const note of ['我想看看桥换个位置。', '只是为了好看']) {
      const { answer } = await call('invite', { changes: ['木桥从中央移到右侧'], note, consent: true })
      console.log(note, answer)
      if (note === '只是为了好看') assert.doesNotMatch(answer, /[?？]/)
      else assert.match(answer, /桥/)
    }
  } finally {
    db.close()
  }
})
