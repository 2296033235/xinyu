import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import {
  mkdtempSync,
  rmSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createApp } from '../server/app.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'xy-ops-'))
  const dataDir = join(dir, '运行目录')
  const backups = join(dir, '备份目录')
  const env = {
    ...process.env,
    XY_DATA: dataDir,
    XY_BACKUP_DIR: backups,
    XY_MODE: 'demo',
    XY_ENABLE_EMAIL: 'no',
    PORT: '0',
  }
  t.after(() => {
    const path = realpathSync(dir)
    if (dirname(path) === realpathSync(tmpdir()) && basename(path).startsWith('xy-ops-'))
      rmSync(path, { recursive: true, maxRetries: 4, retryDelay: 100 })
  })
  function cli(args, { mode = 'demo', success = true, input = '', extra = {} } = {}) {
    const p = spawnSync(process.execPath, ['scripts/ops.mjs', ...args], {
      env: { ...env, XY_MODE: mode, ...extra },
      input,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
    })
    const text = p.stdout + p.stderr
    assert.equal(p.status, success ? 0 : 1, text)
    if (input) assert.ok(!text.includes(input), '密码不应进入标准输出')
    return text.trim()
  }
  const sql = (mode, query) => {
    const db = new DatabaseSync(join(dataDir, mode + '.sqlite'), { readOnly: true })
    try {
      return db.prepare(query).get()
    } finally {
      db.close()
    }
  }
  const backup = (mode = 'demo') => {
    cli(['backup'], { mode })
    return join(
      backups,
      readdirSync(backups)
        .filter((p) => p.startsWith(mode + '-') && p.includes('-manual-'))
        .sort()
        .at(-1),
    )
  }
  return { dataDir, backups, env, cli, sql, backup }
}

test('运维 · 备份验证、演示重置、恢复、重启和跨环境保护', async (t) => {
  const { dataDir, backups, cli, sql, backup } = fixture(t)
  const app = createApp({ dataDir, demo: true })
  const marker = randomUUID()
  app.db
    .prepare('INSERT INTO cm_notes(id,owner,day,body) VALUES(?,?,?,?)')
    .run(marker, 'owner', '2026-01-01', '临时测试心愿')
  app.db
    .prepare('INSERT INTO schedules VALUES(?,?,?,?,?,?,?,?)')
    .run(marker, '临时计划', '重启检查', '全公司', Date.now() + 86400_000, '已排程', '站内消息', 'u01')
  app.db.prepare("INSERT INTO sessions VALUES('a','e01','b',?)").run(Date.now() + 86400_000)
  const sealed = app.ctx.seal(marker)
  await app.close()
  const snap = backup()
  assert.deepEqual(readdirSync(snap).sort(), ['data.sqlite', 'manifest.json'])
  const secret = readFileSync(join(dataDir, 'demo.secret'), 'utf8')
  cli(['reset'], { success: false })
  cli(['reset', '--confirm', 'reset-demo'], { mode: 'pilot', success: false })
  cli(['reset', '--confirm', 'reset-demo'])
  const count = () => sql('demo', "SELECT COUNT(*) n FROM cm_notes WHERE body='临时测试心愿'").n
  assert.equal(count(), 0)
  assert.equal(readFileSync(join(dataDir, 'demo.secret'), 'utf8'), secret)
  assert.ok(readdirSync(backups).some((f) => f.includes('before-reset')))
  cli(['restore', '--file', snap, '--confirm', 'restore-pilot'], { mode: 'pilot', success: false })
  assert.ok(!existsSync(join(dataDir, 'pilot.sqlite')))
  const restore = ['restore', '--file', snap, '--confirm', 'restore-demo']
  cli(restore)
  assert.equal(count(), 1)
  assert.equal(sql('demo', 'SELECT COUNT(*) n FROM sessions').n, 0)
  assert.ok(readdirSync(backups).some((f) => f.includes('before-restore')))
  const restarted = createApp({ dataDir, demo: true })
  assert.equal(restarted.ctx.open(sealed), marker)
  assert.equal(restarted.db.prepare('SELECT state FROM schedules WHERE id=?').get(marker).state, '已排程')
  await restarted.close()
  const path = join(snap, 'data.sqlite')
  const original = readFileSync(path)
  const broken = Buffer.from(original)
  broken[broken.length - 5] ^= 1
  writeFileSync(path, broken)
  assert.match(cli(restore, { success: false }), /校验失败/)
  assert.equal(count(), 1)
  writeFileSync(path, original)
  const mf = join(snap, 'manifest.json')
  const m = JSON.parse(readFileSync(mf, 'utf8'))
  m.meta.reason = 'changed'
  writeFileSync(mf, JSON.stringify(m))
  assert.match(cli(restore, { success: false }), /清单校验失败/)
  assert.equal(count(), 1)
  cli(['backup'], { success: false, extra: { XY_BACKUP_DIR: join(dataDir, 'wrong') } })
  assert.ok(!readdirSync(dataDir).some((n) => n.startsWith('.xy-tmp-')))
})

test('运维 · 试点口令、禁用、会话失效、旧授权及外发计划隔离', async (t) => {
  const { dataDir, cli, sql, backup } = fixture(t)
  const mode = 'pilot'
  const input = randomUUID()
  const add = [
    'add-user',
    '--id',
    'staff1',
    '--role',
    'employee',
    '--dept',
    '客户服务部',
    '--name',
    '测试同事',
    '--password-stdin',
  ]
  cli(add, { success: false, input })
  cli(add, { mode, input: 'short', success: false })
  cli(add, { mode, input })
  cli(add, { mode, input, success: false })
  assert.equal(sql(mode, 'SELECT COUNT(*) n FROM users').n, 1)
  async function login(pass, expected) {
    const app = createApp({ dataDir, demo: false })
    try {
      const base = await app.listen(0)
      const r = await fetch(base + '/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'staff1', password: pass }),
      })
      assert.equal(r.status, expected)
      if (expected === 200) assert.match(r.headers.get('set-cookie'), /Secure/)
    } finally {
      await app.close()
    }
  }
  await login(input, 200)
  cli(['disable-user', '--id', 'staff1', '--confirm', 'disable-staff1'], { mode })
  assert.equal(sql(mode, 'SELECT COUNT(*) n FROM sessions').n, 0)
  await login(input, 401)
  const activate = ['set-password', '--id', 'staff1', '--confirm', 'activate-staff1', '--password-stdin']
  const rotated = randomUUID()
  cli(activate, { mode, input: rotated })
  await login(input, 401)
  await login(rotated, 200)
  const app = createApp({ dataDir, demo: false })
  app.db
    .prepare("INSERT INTO schedules VALUES('s','隔离测试','请查阅','全公司',?,'已排程','企业邮件','u')")
    .run(Date.now() + 86400_000)
  app.db
    .prepare("INSERT INTO sv_care VALUES('c','staff1','care1','已接收',1,?,?,?)")
    .run(Date.now(), Date.now() + 86400_000, app.ctx.seal('模拟'))
  await app.close()
  const snapshot = backup(mode)
  cli(['restore', '--file', snapshot, '--confirm', 'restore-pilot'], { mode })
  assert.equal(sql(mode, 'SELECT COUNT(*) n FROM sessions').n, 0)
  assert.equal(sql(mode, 'SELECT COUNT(*) n FROM users WHERE active=1').n, 0)
  assert.equal(sql(mode, "SELECT state FROM schedules WHERE id='s'").state, '已取消')
  assert.equal(sql(mode, "SELECT details FROM sv_care WHERE id='c'").details, null)
  await login(rotated, 401)
  cli(activate, { mode, input: randomUUID() })
  assert.equal(sql(mode, 'SELECT COUNT(*) n FROM users WHERE active=1').n, 1)
})

test('运维 · 运行中排他、异常退出后的恢复、非法环境拒绝启动', async (t) => {
  const { env, cli } = fixture(t)
  const invalid = spawnSync(process.execPath, ['server/main.mjs'], {
    env: { ...env, XY_MODE: 'typo' },
    timeout: 8000,
    windowsHide: true,
  })
  assert.equal(invalid.status, 1)
  assert.match(String(invalid.stderr), /XY_MODE/)
  const child = spawn(process.execPath, ['server/main.mjs'], {
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  try {
    const [out] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) })
    assert.match(String(out), /隔离演示/)
    assert.match(cli(['backup'], { success: false }), /先停服/)
    assert.match(cli(['reset', '--confirm', 'reset-demo'], { success: false }), /先停服/)
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill('SIGKILL')
      await done
    }
  }
  assert.match(cli(['backup']), /已校验备份/)
})
