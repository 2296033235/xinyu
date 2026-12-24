// Offline maintenance. Only server/main.mjs and this CLI may own a live data directory.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { DatabaseSync, backup } from 'node:sqlite'
import {
  copyFileSync,
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
  constants,
} from 'node:fs'
import { resolve, join, dirname, basename, relative, isAbsolute } from 'node:path'
import { Writable } from 'node:stream'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { init, password, departments, jobs } from '../server/data.mjs'
import { environment, acquire } from '../server/ops-lock.mjs'

function ensure(condition, message) {
  if (!condition) throw Error(message)
}
function regular(file) {
  ensure(existsSync(file) && lstatSync(file).isFile(), '未找到普通文件，请核对目录、环境和密钥。')
}
function keyOf(env) {
  regular(env.secret)
  const text = readFileSync(env.secret, 'utf8').trim()
  ensure(/^[a-f0-9]{64}$/.test(text), '数据库密钥格式不正确。')
  return Buffer.from(text, 'hex')
}
const tag = (key, payload) =>
  createHmac('sha256', key).update('xy-backup-v1\0').update(JSON.stringify(payload)).digest()
async function hash(file) {
  const h = createHash('sha256')
  for await (const data of createReadStream(file)) h.update(data)
  return h.digest('hex')
}
function validate(db, env) {
  ensure(db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok', 'SQLite 完整性检查失败。')
  ensure(!db.prepare('PRAGMA foreign_key_check').get(), 'SQLite 外键检查失败。')
  const version = db.prepare('PRAGMA user_version').get().user_version
  ensure(version === 1, '此工具不能处理该数据库版本。')
  const expected = createHmac('sha256', keyOf(env))
    .update(env.mode + ':check')
    .digest('hex')
  ensure(db.prepare("SELECT v FROM meta WHERE k='key'").get()?.v === expected, '数据库密钥与运行环境不一致。')
  return version
}
function removeTemporary(folder, root, names) {
  // Only files in this invocation's fresh private directory are ever unlinked.
  ensure(dirname(folder) === root && basename(folder).startsWith('.xy-tmp-'), '暂存路径异常。')
  for (const file of names) {
    const path = join(folder, file)
    if (dirname(path) === folder && existsSync(path)) unlinkSync(path)
  }
  rmdirSync(folder)
}
const dbFiles = (file) => [file, file + '-wal', file + '-shm', file + '-journal']
function scratch(root) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  return mkdtempSync(join(root, '.xy-tmp-'))
}
function consolidate(file, env, prepareRestore = false) {
  regular(file)
  const db = new DatabaseSync(file)
  try {
    const version = validate(db, env)
    ensure(db.prepare('PRAGMA journal_mode=DELETE').get().journal_mode === 'delete', '暂存库仍在使用。')
    if (prepareRestore) {
      // Never resurrect old sessions, withdrawn authorizations, disabled staff access, or mail sends.
      db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE; DELETE FROM sessions;')
      if (!env.demo) {
        db.exec('UPDATE users SET active=0')
        const table = (name) =>
          db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name)
        if (table('sv_care'))
          db.exec("UPDATE sv_care SET details=NULL,state='已撤回',rev=rev+1 WHERE details IS NOT NULL")
        if (table('schedules'))
          db.exec("UPDATE schedules SET state='已取消' WHERE state='已排程' AND channel='企业邮件'")
      }
      db.prepare("INSERT INTO audit_log(who,action,time) VALUES(NULL,'ops.restore',?)").run(Date.now())
      db.exec('COMMIT')
      validate(db, env)
    }
    return version
  } finally {
    db.close()
  }
}
async function snapshot(env, reason = 'manual') {
  regular(env.database)
  const key = keyOf(env)
  const root = resolve(process.env.XY_BACKUP_DIR || env.dataDir + '.backups')
  const fromData = relative(env.dataDir, root)
  ensure(
    isAbsolute(fromData) || fromData === '..' || fromData.startsWith('..\\') || fromData.startsWith('../'),
    '备份目录必须位于运行数据目录之外。',
  )
  const tmp = scratch(root)
  const file = join(tmp, 'data.sqlite')
  const name = [
    env.mode,
    new Date().toISOString().replace(/[:.]/g, '-'),
    reason,
    randomUUID().slice(0, 8),
  ].join('-')
  const output = join(root, name)
  try {
    const db = new DatabaseSync(env.database)
    try {
      validate(db, env)
      ensure(!db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy, '数据库仍被其他进程占用。')
      await backup(db, file)
    } finally {
      db.close()
    }
    const version = consolidate(file, env)
    const meta = {
      format: 1,
      version,
      mode: env.mode,
      reason,
      created: new Date().toISOString(),
      bytes: lstatSync(file).size,
      sha256: await hash(file),
    }
    const manifest = { meta, mac: tag(key, meta).toString('hex') }
    writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {
      mode: 0o600,
      flag: 'wx',
      flush: true,
    })
    renameSync(tmp, output)
    console.log('已校验备份 ' + output)
    return output
  } finally {
    if (existsSync(tmp)) removeTemporary(tmp, root, [...dbFiles('data.sqlite'), 'manifest.json'])
  }
}
async function replace(file, env, reason) {
  if (existsSync(env.database)) await snapshot(env, reason)
  const sidecars = dbFiles(env.database).slice(1)
  ensure(!sidecars.some((path) => existsSync(path)), '检测到 SQLite 伴随文件，请确认已停服并执行安全检查。')
  // Staged in a direct child of the live directory. No copy/unlink fallback on rename failure.
  renameSync(file, env.database)
}
async function restore(env, folder) {
  ensure(folder, '请用 --file 指定备份目录。')
  const root = resolve(folder)
  const manifestFile = join(root, 'manifest.json')
  const from = join(root, 'data.sqlite')
  regular(manifestFile)
  regular(from)
  ensure(lstatSync(manifestFile).size < 16384, '备份清单异常。')
  const { meta, mac } = JSON.parse(readFileSync(manifestFile, 'utf8'))
  ensure(meta?.format === 1 && meta.version === 1 && meta.mode === env.mode, '恢复目录与环境或版本不匹配。')
  ensure(
    typeof mac === 'string' &&
      /^[0-9a-f]{64}$/.test(mac) &&
      timingSafeEqual(Buffer.from(mac, 'hex'), tag(keyOf(env), meta)),
    '清单校验失败，请核对原密钥和备份内容。',
  )
  ensure(meta.bytes === lstatSync(from).size, '备份文件长度不匹配。')
  const tmp = scratch(env.dataDir)
  const file = join(tmp, 'restore.sqlite')
  try {
    copyFileSync(from, file, constants.COPYFILE_EXCL)
    ensure((await hash(file)) === meta.sha256, '备份内容校验失败。')
    consolidate(file, env, true)
    await replace(file, env, 'before-restore')
    console.log(
      '已恢复 ' +
        env.mode +
        '，旧会话已失效。' +
        (env.demo
          ? ''
          : '试点账号已全部冻结，请核验后逐个设置新密码。旧关爱授权已撤销，未执行的邮件排程已取消。'),
    )
  } finally {
    removeTemporary(tmp, env.dataDir, dbFiles('restore.sqlite'))
  }
}
async function reset(env) {
  ensure(env.demo, '试点数据库禁止重置。')
  if (existsSync(env.database)) keyOf(env)
  const { createApp } = await import('../server/app.mjs')
  const tmp = scratch(env.dataDir)
  const file = join(tmp, 'demo.sqlite')
  const secret = join(tmp, 'demo.secret')
  try {
    if (existsSync(env.secret)) {
      keyOf(env)
      copyFileSync(env.secret, secret, constants.COPYFILE_EXCL)
    }
    const fresh = createApp({ dataDir: tmp, demo: true })
    await fresh.close()
    consolidate(file, { ...env, secret })
    if (!existsSync(env.secret)) copyFileSync(secret, env.secret, constants.COPYFILE_EXCL)
    await replace(file, env, 'before-reset')
    console.log('已重建演示数据，试点库未变更。')
  } finally {
    removeTemporary(tmp, env.dataDir, [...dbFiles('demo.sqlite'), 'demo.secret'])
  }
}
async function secretInput(fromPipe) {
  let pass
  if (fromPipe) {
    ensure(!process.stdin.isTTY, '请从受控管道输入单行密码。')
    pass = readFileSync(0, 'utf8').replace(/\r?\n$/, '')
  } else {
    ensure(process.stdin.isTTY, '请用交互终端输入口令，或使用 --password-stdin 和安全管道。')
    const output = new Writable({
      write(chunk, enc, done) {
        done()
      },
    })
    const input = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 })
    try {
      process.stderr.write('新密码（隐藏输入） ')
      pass = await input.question('')
      process.stderr.write('\n再输一次 ')
      ensure(pass === (await input.question('')), '两次密码不一致。')
      process.stderr.write('\n')
    } finally {
      input.close()
    }
  }
  ensure(
    pass.length >= 15 && pass.length <= 256 && !/[\r\n\0]/.test(pass) && pass.trim().length >= 15,
    '请输入 15 至 256 个字符的单行密码。',
  )
  return password(pass)
}
async function userChange(env, command, args) {
  ensure(!env.demo, '账号运维仅允许 XY_MODE=pilot。')
  const { id, name, role } = args
  ensure(
    typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}$/.test(id),
    '账号应以字母或数字开头，共 2 到 64 位。',
  )
  let dept, job
  if (command === 'add-user') {
    const label = (s) =>
      typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= 48 && !/[\r\n\0]/.test(s)
    ensure(label(name), '请用 --name 指定姓名。')
    ensure(
      ['employee', 'union', 'leader', 'care'].includes(role),
      '--role 必须为 employee、union、leader 或 care。',
    )
    const office = { union: '公司工会', care: '关爱中心' }
    dept = office[role] || args.dept
    ensure(
      office[role] ? !args.dept || args.dept === dept : departments.includes(dept),
      '请核对角色和部门。员工与单位正职可用部门为 ' + departments.join('、'),
    )
    job =
      args.job ||
      { union: '工会管理员', care: '关爱专员', leader: '单位正职' }[role] ||
      jobs[departments.indexOf(dept)]
    ensure(label(job), '岗位名称无效。')
  } else {
    regular(env.database)
    if (command === 'disable-user')
      ensure(args.confirm === 'disable-' + id, '禁用账号需提供 --confirm disable-' + id)
    if (command === 'set-password')
      ensure(args.confirm === 'activate-' + id, '重设密码并启用需提供 --confirm activate-' + id)
  }
  const hash = command === 'disable-user' ? null : await secretInput(args['password-stdin'])
  const { db, tx, audit } = init(env.dataDir, false)
  try {
    tx(() => {
      const exists = db.prepare('SELECT 1 FROM users WHERE id=?').get(id)
      if (command === 'add-user') {
        ensure(!exists, '该账号已存在，不能覆盖。')
        db.prepare('INSERT INTO users(id,name,role,dept,job,hash) VALUES(?,?,?,?,?,?)').run(
          id,
          name,
          role,
          dept,
          job,
          hash,
        )
      } else {
        ensure(exists, '找不到指定账号。')
        if (command === 'disable-user') db.prepare('UPDATE users SET active=0 WHERE id=?').run(id)
        else db.prepare('UPDATE users SET hash=?,active=1 WHERE id=?').run(hash, id)
        db.prepare('DELETE FROM sessions WHERE uid=?').run(id)
      }
      audit(id, 'ops.' + command)
    })
    console.log(
      command === 'disable-user' ? '账号已停用，原会话已失效。' : '账号已启用，旧密码和旧会话无法继续使用。',
    )
  } finally {
    db.close()
  }
}
async function main() {
  const [, , command, ...argv] = process.argv
  const commands = {
    backup: [],
    restore: ['file', 'confirm'],
    reset: ['confirm'],
    'add-user': ['id', 'name', 'role', 'dept', 'job', 'password-stdin'],
    'disable-user': ['id', 'confirm'],
    'set-password': ['id', 'confirm', 'password-stdin'],
  }
  ensure(
    Object.hasOwn(commands, command),
    '请选择 backup、restore、reset、add-user、disable-user 或 set-password。',
  )
  const options = Object.fromEntries(
    commands[command].map((k) => [k, { type: k === 'password-stdin' ? 'boolean' : 'string' }]),
  )
  const { values } = parseArgs({ args: argv, options })
  const env = environment()
  if (command === 'reset')
    ensure(env.demo && values.confirm === 'reset-demo', '只能在演示模式使用 --confirm reset-demo。')
  if (command === 'restore')
    ensure(values.confirm === 'restore-' + env.mode, '请核对目标环境并提供 --confirm restore-' + env.mode)
  const release = acquire(env)
  try {
    if (command === 'backup') await snapshot(env)
    else if (command === 'restore') await restore(env, values.file)
    else if (command === 'reset') await reset(env)
    else await userChange(env, command, values)
  } finally {
    release()
  }
}
main().catch((err) => {
  const detail = err.code?.startsWith('ERR_PARSE_ARGS')
    ? '参数无效，请对照 docs/ops.md。'
    : err instanceof SyntaxError
      ? '备份清单格式错误。'
      : err.message
  console.error('运维未完成。' + detail)
  process.exitCode = 1
})
