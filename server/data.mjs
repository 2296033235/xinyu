import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { departments, jobs, seedUsers } from './roster.mjs'
import { protect } from './protect.mjs'
export { departments, jobs }
const chars = (n) => randomBytes(n).toString('hex')
export function password(value, salt = chars(16)) {
  return salt + ':' + scryptSync(value, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 67108864 }).toString('hex')
}
export function check(value, stored) {
  const hash = password(value, stored.split(':')[0])
  return timingSafeEqual(Buffer.from(hash), Buffer.from(stored))
}
export function init(dataDir, demo) {
  mkdirSync(dataDir, { recursive: true })
  const prefix = demo ? 'demo' : 'pilot',
    keyfile = resolve(dataDir, prefix + '.secret'),
    file = resolve(dataDir, prefix + '.sqlite')
  if (!existsSync(keyfile)) {
    if (existsSync(file)) throw Error('数据库密钥缺失，请从密钥保管处恢复')
    writeFileSync(keyfile, chars(32), { mode: 0o600, flag: 'wx' })
  }
  const key = Buffer.from(readFileSync(keyfile, 'utf8').trim(), 'hex')
  if (key.length !== 32) throw Error('密钥格式错误')
  const { digest, seal, open } = protect(key)
  const db = new DatabaseSync(file)
  db.exec(
    'PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;',
  )
  function tx(fn) {
    if (db.isTransaction) return fn()
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      if (result instanceof Promise) throw Error('异步事务不受支持')
      db.exec('COMMIT')
      return result
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw e
    }
  }
  const migrations = [
    `CREATE TABLE meta(k TEXT PRIMARY KEY,v TEXT NOT NULL);
     CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('employee','union','leader','care')), dept TEXT NOT NULL, job TEXT NOT NULL,active INTEGER DEFAULT 1,hash TEXT NOT NULL);
     CREATE TABLE sessions(token TEXT PRIMARY KEY,uid TEXT REFERENCES users(id),csrf TEXT,expires INTEGER);
     CREATE TABLE audit_log(rowid INTEGER PRIMARY KEY,who TEXT,action TEXT,time INTEGER);
     CREATE TABLE inbox(id INTEGER PRIMARY KEY,uid TEXT REFERENCES users(id),title TEXT,body TEXT,route TEXT,time INTEGER,seen INTEGER DEFAULT 0);
     CREATE INDEX inbox_owner ON inbox(uid,time DESC);`,
  ]
  const version = db.prepare('PRAGMA user_version').get().user_version
  if (version > migrations.length) throw Error('数据库高于当前版本')
  tx(() => {
    for (let i = version; i < migrations.length; i++)
      db.exec(migrations[i] + ' PRAGMA user_version=' + (i + 1))
    const ref = digest(prefix + ':check')
    db.prepare("INSERT OR IGNORE INTO meta VALUES('key',?)").run(ref)
    if (db.prepare("SELECT v FROM meta WHERE k='key'").get().v !== ref) throw Error('密钥与环境不匹配')
  })
  function audit(uid, action) {
    db.prepare('INSERT INTO audit_log(who,action,time) VALUES(?,?,?)').run(
      uid ? digest('audit:' + uid).slice(0, 20) : null,
      action,
      Date.now(),
    )
  }
  function notify(uid, title, body, route) {
    db.prepare('INSERT INTO inbox(uid,title,body,route,time) VALUES(?,?,?,?,?)').run(
      uid,
      title,
      body,
      route,
      Date.now(),
    )
  }
  return { db, tx, audit, notify, digest, seal, open, departments, demo }
}
export function seedAccounts(db) {
  return seedUsers(db, password('Island!2026'))
}
