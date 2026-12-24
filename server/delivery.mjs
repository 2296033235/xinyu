import { randomUUID } from 'node:crypto'
export default function delivery({ db, get, post, departments, tx, notify, fail, demo, audit, nodemailer }) {
  db.exec(`CREATE TABLE IF NOT EXISTS schedules(id TEXT PRIMARY KEY,title TEXT,body TEXT,dept TEXT,at INTEGER,state TEXT,channel TEXT,creator TEXT);
 CREATE TABLE IF NOT EXISTS deliveries(schedule TEXT,uid TEXT,status TEXT,tries INTEGER,reason TEXT,ref TEXT UNIQUE,PRIMARY KEY(schedule,uid));`)
  const union = ['union'],
    run = (q, ...a) => db.prepare(q).run(...a),
    list = (q, ...a) => db.prepare(q).all(...a)
  const email =
    !demo && process.env.XY_ENABLE_EMAIL === 'yes' && process.env.XY_MAIL_DOMAIN && process.env.XY_SMTP_HOST
  const transport = email
    ? nodemailer.createTransport({
        host: process.env.XY_SMTP_HOST,
        port: 465,
        secure: true,
        auth: { user: process.env.XY_SMTP_USER, pass: process.env.XY_SMTP_PASS },
        connectionTimeout: 8000,
        socketTimeout: 10000,
      })
    : null
  const sendMail = async (d) => {
    try {
      if (!transport || !/^[\w.-]+$/.test(d.uid)) throw Error()
      const result = await transport.sendMail({
        from: process.env.XY_SMTP_USER,
        to: d.uid + '@' + process.env.XY_MAIL_DOMAIN,
        subject: '心屿有新消息',
        text: '请登录心屿，在消息中心查阅。',
        messageId: '<' + d.ref + '@' + process.env.XY_MAIL_DOMAIN + '>',
      })
      if (!result.accepted?.length) throw Error()
      run("UPDATE deliveries SET status='已投递',reason='' WHERE ref=?", d.ref)
    } catch {
      run("UPDATE deliveries SET status='待核验',reason='邮件网关未确认，需人工核验回执' WHERE ref=?", d.ref)
    }
  }
  function tick() {
    const outgoing = []
    tx(() => {
      for (const plan of list("SELECT * FROM schedules WHERE state='已排程' AND at<=?", Date.now())) {
        const people = list(
          "SELECT id FROM users WHERE active=1 AND role='employee' AND (dept=? OR ?='全公司')",
          plan.dept,
          plan.dept,
        )
        for (const { id } of people) {
          const ref = randomUUID()
          if (!run("INSERT OR IGNORE INTO deliveries VALUES(?,?,'已投递',1,'',?)", plan.id, id, ref).changes)
            continue
          notify(id, plan.title, plan.body, 'events')
          if (plan.channel === '故障演练')
            run("UPDATE deliveries SET status='失败',reason='隔离网关模拟超时，站内已送达' WHERE ref=?", ref)
          if (plan.channel === '企业邮件') {
            run("UPDATE deliveries SET status='发送中' WHERE ref=?", ref)
            outgoing.push({ uid: id, ref })
          }
        }
        run('UPDATE schedules SET state=? WHERE id=?', people.length ? '已执行' : '无接收人', plan.id)
      }
    })
    for (const d of outgoing) void sendMail(d)
  }
  run("UPDATE deliveries SET status='待核验',reason='重启后请核验原回执' WHERE status='发送中'")
  get('/calendar', union, () => ({
    channels: ['站内消息', ...(demo ? ['隔离邮件', '故障演练'] : email ? ['企业邮件'] : [])],
    plans: list(`SELECT s.*,COUNT(d.ref) AS total, COUNT(CASE WHEN d.status='已投递' THEN 1 END) AS sent,
 COUNT(CASE WHEN d.status='失败' THEN 1 END) AS failed,MAX(d.reason) AS reason, MAX(d.tries) AS tries FROM schedules s LEFT JOIN deliveries d ON d.schedule=s.id GROUP BY s.id ORDER BY s.at DESC`),
  }))
  post('/calendar/create', union, ({ body: b, user }) => {
    const { at, dept, channel, title, body } = b
    if (
      !['全公司', ...departments].includes(dept) ||
      !Number.isSafeInteger(at) ||
      at < Date.now() - 60000 ||
      at > Date.now() + 366 * 86400000 ||
      !['站内消息', ...(demo ? ['隔离邮件', '故障演练'] : email ? ['企业邮件'] : [])].includes(channel) ||
      ![title, body].every((s, i) => typeof s === 'string' && s.trim() && s.length <= [80, 800][i])
    )
      fail(400, '请检查日期、接收范围和消息内容')
    const id = randomUUID()
    run("INSERT INTO schedules VALUES (?,?,?,?,?,'已排程',?,?)", id, title, body, dept, at, channel, user.id)
    audit(user.id, 'calendar.create')
    tick()
    return { id }
  })
  post('/calendar/:id/cancel', union, ({ params, user }) => {
    if (!run("UPDATE schedules SET state='已取消' WHERE id=? AND state='已排程'", params.id).changes)
      fail(409, '计划已执行或取消')
    audit(user.id, 'calendar.cancel')
  })
  post('/calendar/:id/retry', union, ({ params, user }) => {
    const result = run(
      "UPDATE deliveries SET status='已投递',tries=tries+1,reason='隔离网关重试已确认' WHERE schedule=? AND status='失败' AND EXISTS(SELECT 1 FROM schedules WHERE id=? AND channel='故障演练')",
      params.id,
      params.id,
    )
    if (!result.changes) fail(409, '没有可以重试的隔离投递')
    audit(user.id, 'calendar.retry')
    return { count: result.changes }
  })
  return tick
}
