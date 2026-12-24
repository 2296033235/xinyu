import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'

const day = 86400000
const roles = ['care', 'employee']
const purposes = ['希望专员联系我', '希望安排专业转介', '希望优先联系并安排专业转介']
const ongoing = ['待接收', '已接收', '已预约', '改约中', '已确认', '已转介']

export default function registerCare(ctx, threshold) {
  const { db, get, post, tx, fail, notify, audit, seal, open, demo } = ctx
  db.exec(`
    CREATE TABLE IF NOT EXISTS sv_care (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, recipient TEXT NOT NULL, state TEXT NOT NULL, rev INTEGER NOT NULL,
      created INTEGER NOT NULL, expires INTEGER NOT NULL, details TEXT
    );
    CREATE INDEX IF NOT EXISTS sv_assigned ON sv_care(recipient,expires,state);
    CREATE INDEX IF NOT EXISTS sv_requester ON sv_care(owner,created);
    CREATE UNIQUE INDEX IF NOT EXISTS sv_one_pending ON sv_care(owner,recipient)
      WHERE state NOT IN ('已撤回','已到期','已办结');
  `)
  const events = new EventEmitter()
  const all = (s, ...p) => db.prepare(s).all(...p)
  const one = (s, ...p) => db.prepare(s).get(...p)
  const run = (s, ...p) => db.prepare(s).run(...p)
  const notice = (id) => notify(id, '心屿有新消息', '请登录后查看服务进度。', 'care')
  const text = (v, max = 100) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max) fail(400, '请完整填写必要信息并检查字数')
    return v.trim()
  }
  const find = (id) =>
    one(`SELECT c.*,u.name FROM sv_care c JOIN users u ON c.recipient=u.id WHERE c.id=?`, id)
  const active = (r) => ongoing.includes(r.state) && r.expires > Date.now()
  const canRead = (r, user) =>
    r &&
    ((user.role === 'employee' && r.owner === user.id) ||
      (user.role === 'care' && r.recipient === user.id && active(r)))
  const deny = () => fail(404, '授权已失效或当前账号无权查看')
  function expire() {
    for (const { id } of all('SELECT id FROM sv_care WHERE details IS NOT NULL AND expires<=?', Date.now())) {
      run(
        `UPDATE sv_care SET details=NULL,state=CASE WHEN state='已办结' THEN state ELSE '已到期' END,
        rev=rev+1 WHERE id=?`,
        id,
      )
      events.emit(id)
    }
  }
  const brief = (r) => ({
    id: r.id,
    rev: r.rev,
    state: r.state,
    created: r.created,
    expires: r.expires,
    name: r.name,
  })
  get('/survey/care', roles, ({ user }) => {
    expire()
    const mine = user.role === 'employee'
    const people = mine ? all("SELECT id,name FROM users WHERE role='care' AND active=1 ORDER BY id") : []
    const rows = all(
      `SELECT c.id, c.state,c.rev,c.created,c.expires,u.name FROM sv_care c
      JOIN users u ON c.recipient=u.id WHERE ${mine ? 'c.owner' : 'c.recipient'}=? ORDER BY c.created DESC`,
      user.id,
    )
    return { people, purposes, requests: rows.filter((r) => mine || active(r)).map(brief) }
  })
  get('/survey/care/detail/:id', roles, ({ params, user }) => {
    const r = find(params.id)
    if (!canRead(r, user)) deny()
    return {
      ...brief(r),
      active: active(r),
      details: r.details && r.expires > Date.now() ? JSON.parse(open(r.details)) : null,
    }
  })
  // Long-poll version changes, never return details through a pending connection. Re-read with
  // current auth after each change. Timer bounds visibility even if an expiry job is delayed.
  get('/survey/care/watch/:id', roles, ({ params, user, query, signal }) => {
    const r = find(params.id)
    if (!canRead(r, user) || !active(r) || String(r.rev) !== query.rev) return { changed: true }
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        events.removeListener(r.id, done)
        signal?.removeEventListener('abort', done)
        const now = find(r.id)
        resolve({ changed: !canRead(now, user) || !active(now) || r.rev !== now.rev })
      }
      const timer = setTimeout(done, Math.min(15000, Math.max(1, r.expires - Date.now())))
      events.once(r.id, done)
      signal?.addEventListener('abort', done, { once: true })
    })
  })

  function request(user, b, silent = false) {
    expire()
    if (b.consent !== true || !purposes.includes(b.purpose) || ![1, 3, 7, 14].includes(b.days))
      fail(400, '请核对用途、期限并明确授权')
    const recipient = one("SELECT id FROM users WHERE id=? AND role='care' AND active=1", text(b.recipient))
    if (!recipient) fail(400, '请指定在岗专员')
    if (
      one(
        "SELECT id FROM sv_care WHERE owner=? AND recipient=? AND state NOT IN ('已撤回','已到期','已办结')",
        user.id,
        b.recipient,
      )
    ) {
      fail(409, '这位专员已有您的申请，请在原申请中跟进')
    }
    const id = randomUUID(),
      created = Date.now()
    const data = {
      purpose: b.purpose,
      contact: text(b.contact, 80),
      history: [{ state: '待接收', time: created, actor: '员工' }],
    }
    run(
      "INSERT INTO sv_care VALUES(?,?,?,'待接收',1,?,?,?)",
      id,
      user.id,
      b.recipient,
      created,
      created + b.days * day,
      seal(JSON.stringify(data)),
    )
    if (!silent) {
      notice(b.recipient)
      audit(null, 'care.grant')
    }
    return { id }
  }
  post('/survey/care/request', ['employee'], ({ user, body }) => tx(() => request(user, body)))

  function change(user, id, b, silent = false) {
    const r = find(id)
    if (!canRead(r, user) || !active(r)) deny()
    const employee = user.role === 'employee'
    if (b.action === 'revoke' && employee) {
      run("UPDATE sv_care SET state='已撤回',details=NULL,rev=rev+1 WHERE id=?", id)
      audit(null, 'care.revoke')
      events.emit(id)
      return { state: '已撤回' }
    }
    if (r.rev !== b.rev) fail(409, '办理进度已更新，请重新查看')
    const details = JSON.parse(open(r.details))
    let state
    const event = { time: Date.now(), actor: employee ? '员工' : '专员' }
    if (!employee && b.action === 'accept' && r.state === '待接收') state = '已接收'
    if (r.state !== '待接收') {
      if (!employee && b.action === 'book') state = '已预约'
      if (employee && b.action === 'move') state = '改约中'
      if (employee && b.action === 'confirm' && r.state === '已预约') state = '已确认'
      if (!employee && b.action === 'refer') state = '已转介'
      if (b.action === 'close') state = '已办结'
    }
    if (!state) fail(409, '当前进度不支持这项操作')
    if (['已预约', '改约中'].includes(state)) {
      if (!Number.isSafeInteger(b.when) || b.when <= Date.now() || b.when >= r.expires)
        fail(400, '请在授权期限内选择将来时间')
      event.when = b.when
    }
    if (state === '已转介' && !purposes.slice(1).includes(details.purpose))
      fail(403, '此次授权不包含专业转介')
    if (['已预约', '已转介'].includes(state)) event.note = text(b.note, 160)
    if (state === '已办结') delete details.contact
    details.history.push({ ...event, state })
    if (
      !run(
        'UPDATE sv_care SET state=?,details=?,rev=rev+1 WHERE id=? AND rev=? AND expires>?',
        state,
        seal(JSON.stringify(details)),
        id,
        r.rev,
        Date.now(),
      ).changes
    )
      deny()
    if (!silent) {
      notice(employee ? r.recipient : r.owner)
      audit(null, 'care.progress')
    }
    events.emit(id)
    return { state }
  }
  post('/survey/care/change/:id', roles, ({ user, params, body }) => tx(() => change(user, params.id, body)))

  return {
    expire,
    summary() {
      const { n, closed, done, pending } = one(`SELECT COUNT(*) n,
        COUNT(CASE WHEN state='已办结' THEN 1 END) closed,
        COUNT(DISTINCT CASE WHEN state='已办结' THEN owner END) done,
        COUNT(DISTINCT CASE WHEN state!='已办结' THEN owner END) pending FROM sv_care`)
      return done >= threshold && pending >= threshold
        ? { careTotal: n, careClosed: closed }
        : { careTotal: null, careClosed: null }
    },
    seed() {
      if (!demo || !one("SELECT id FROM users WHERE id='c01'")) return
      for (let i = 1; i <= 12; i++) {
        const { id } = request(
          { id: 'e' + String(i + 2).padStart(2, '0') },
          {
            recipient: 'c01',
            purpose: purposes[1],
            contact: '演示分机 80' + String(i).padStart(2, '0'),
            days: 7,
            consent: true,
          },
          true,
        )
        const specialist = { id: 'c01', role: 'care' }
        if (i > 1) change(specialist, id, { action: 'accept', rev: 1 }, true)
        if (i > 6) change(specialist, id, { action: 'close', rev: 2 }, true)
        else if (i > 2)
          change(
            specialist,
            id,
            { action: 'book', rev: 2, when: Date.now() + day + i * 3600000, note: '演示 · 一楼关爱室面谈' },
            true,
          )
      }
    },
  }
}
