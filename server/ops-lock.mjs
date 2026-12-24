import { mkdirSync, writeFileSync, unlinkSync, existsSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function environment() {
  const mode = process.env.XY_MODE ?? 'demo'
  if (!['demo', 'pilot'].includes(mode)) throw Error('XY_MODE 只接受 demo 或 pilot')
  const dataDir = resolve(process.env.XY_DATA || '.local')
  return {
    mode,
    dataDir,
    demo: mode === 'demo',
    database: resolve(dataDir, mode + '.sqlite'),
    secret: resolve(dataDir, mode + '.secret'),
  }
}

// A separate SQLite file provides a process-scoped OS lock, including on Windows.
// The pid file is informational. An interrupted process leaves no stale OS lock.
export function acquire({ mode, dataDir }) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const pid = resolve(dataDir, mode + '.pid')
  const gate = resolve(dataDir, mode + '.ops-lock')
  if ([gate, pid].some((file) => existsSync(file) && !lstatSync(file).isFile())) throw Error('运行锁路径异常')
  const lock = new DatabaseSync(gate)
  try {
    lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE')
  } catch {
    lock.close()
    throw Error('当前环境已被服务或其他运维进程占用，请先停服并等待任务退出。')
  }
  try {
    if (existsSync(pid)) unlinkSync(pid)
    writeFileSync(pid, String(process.pid), { mode: 0o600, flag: 'wx' })
  } catch (e) {
    lock.close()
    throw e
  }
  let held = true
  const release = () => {
    if (!held) return
    held = false
    process.removeListener('exit', release)
    try {
      unlinkSync(pid)
    } catch {
      /* stale PID is replaced by the next owner */
    }
    lock.close()
  }
  process.once('exit', release)
  return release
}
