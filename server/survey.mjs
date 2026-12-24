import { randomUUID } from 'node:crypto'
import { library, pending, rating, scoring } from './survey-catalog.mjs'
import registerCare from './survey-care.mjs'

const day = 86400000
const timeZone = 8 * 3600000
// Calendar and deadlines are always in China Standard Time, including on UTC servers.
export function quarter(t, offset = 0) {
  const d = new Date(t + timeZone)
  const start = Date.UTC(d.getUTCFullYear(), (Math.floor(d.getUTCMonth() / 3) + offset) * 3) - timeZone
  const next = new Date(start + timeZone)
  return { start, label: next.getUTCFullYear() + ' Q' + (Math.floor(next.getUTCMonth() / 3) + 1) }
}
const round = (v) => Math.round(v * 2) / 2
const employee = ['employee']
const union = ['union']
const managers = ['union', 'leader']

export default function register(ctx) {
  const { db, get, post, tx, fail, notify, audit, seal, open, digest, departments, demo } = ctx
  const threshold = demo ? 5 : 10
  const invitation = demo ? () => null : ctx.approvedSupport()
  const care = registerCare(ctx, threshold)
  const all = (s, ...args) => db.prepare(s).all(...args)
  const one = (s, ...args) => db.prepare(s).get(...args)
  const run = (s, ...args) => db.prepare(s).run(...args)
  db.exec(`
    CREATE TABLE IF NOT EXISTS sv_drafts(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, rev INTEGER NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sv_batches(
      id TEXT PRIMARY KEY, schedule TEXT NOT NULL, period TEXT NOT NULL, dept TEXT NOT NULL,
      signature TEXT NOT NULL, data TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL,
      invited INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0, aggregate TEXT,
      UNIQUE(period,dept,signature), UNIQUE(schedule,period,dept)
    );
    CREATE INDEX IF NOT EXISTS sv_due ON sv_batches(closed,invited,starts,ends);
    CREATE TABLE IF NOT EXISTS sv_entries(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, batch TEXT REFERENCES sv_batches(id), template TEXT NOT NULL,
      data TEXT NOT NULL, answers TEXT NOT NULL, rev INTEGER NOT NULL, updated INTEGER NOT NULL, submitted INTEGER,
      UNIQUE(batch,owner)
    );
    CREATE INDEX IF NOT EXISTS sv_mine ON sv_entries(owner,updated);
    CREATE UNIQUE INDEX IF NOT EXISTS sv_private_draft ON sv_entries(owner,template)
      WHERE batch IS NULL AND submitted IS NULL;
    CREATE TABLE IF NOT EXISTS sv_actions(
      id TEXT PRIMARY KEY, batch TEXT NOT NULL REFERENCES sv_batches(id),
      title TEXT NOT NULL, owner TEXT NOT NULL, due INTEGER NOT NULL, metric TEXT NOT NULL,
      review TEXT, completed INTEGER, UNIQUE(batch,title)
    );
  `)
  const text = (value, max = 100) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
      fail(400, '请完整填写，检查文字长度')
    return value.trim()
  }
  const ownerOf = (user) => digest('survey-owner:' + user.id)
  const missing = () => fail(404, '内容不存在或当前账号无权访问')
  const scope = (u, dept) => u.role === 'union' || (u.role === 'leader' && u.dept === dept)
  const notifyPrivate = (id) => notify(id, '心屿有新消息', '请登录后在测评中心查看。', 'survey')
  const signature = (data) => digest(JSON.stringify([data.questions, rating, scoring]))
  function reportRecipients(dept) {
    return all(
      "SELECT id,name FROM users WHERE active=1 AND (role='union' OR (role='leader' AND dept=?)) ORDER BY role,id",
      dept,
    )
  }

  // A closed batch can only emit a single, immutable, whole-department summary. No live counts,
  // date filters, subgroups or company-wide totals that might reveal suppressed groups.
  function aggregate(batch) {
    const values = all('SELECT answers FROM sv_entries WHERE batch=? AND submitted IS NOT NULL', batch.id)
    if (values.length < threshold) return null
    const sums = JSON.parse(batch.data).questions.map(() => 0)
    for (const { answers } of values) {
      JSON.parse(open(answers)).forEach((n, i) => {
        sums[i] += n
      })
    }
    const means = sums.map((n) => round(n / values.length))
    return {
      n: values.length,
      means,
      avg: round(sums.reduce((a, b) => a + b, 0) / sums.length / values.length),
    }
  }
  function due(now = Date.now(), silent = false) {
    const batches = all(
      'SELECT * FROM sv_batches WHERE closed=0 AND starts<=? AND (invited=0 OR ends<=?) ORDER BY starts',
      now,
      now,
    )
    for (const batch of batches) {
      if (now >= batch.ends) {
        const result = aggregate(batch)
        run(
          'UPDATE sv_batches SET closed=1,aggregate=? WHERE id=?',
          result && JSON.stringify(result),
          batch.id,
        )
        if (result && !silent) for (const u of reportRecipients(batch.dept)) notifyPrivate(u.id)
      } else {
        run('UPDATE sv_batches SET invited=1 WHERE id=?', batch.id)
        if (!silent)
          for (const u of all(
            "SELECT id FROM users WHERE active=1 AND role='employee' AND dept=?",
            batch.dept,
          ))
            notifyPrivate(u.id)
      }
    }
  }
  const tick = () =>
    tx(() => {
      due()
      care.expire()
    })
  function makeBatch(schedule, period, dept, data, starts, ends) {
    const id = randomUUID()
    if (
      one(
        'SELECT id FROM sv_batches WHERE period=? AND dept=? AND signature=?',
        period,
        dept,
        signature(data),
      )
    ) {
      fail(409, dept + ' 在 ' + period + ' 已安排相同题项，请勿重复发布')
    }
    run(
      'INSERT INTO sv_batches(id,schedule,period,dept,signature,data,starts,ends) VALUES(?,?,?,?,?,?,?,?)',
      id,
      schedule,
      period,
      dept,
      signature(data),
      JSON.stringify(data),
      starts,
      ends,
    )
    return id
  }

  function draft(user, id) {
    const row = one('SELECT * FROM sv_drafts WHERE id=? AND owner=?', text(id), user.id)
    if (!row) missing()
    return { ...JSON.parse(row.data), id: row.id, rev: row.rev }
  }
  function template(id) {
    const item = library.find((q) => q.id === id)
    if (!item) fail(400, '请选择已开放的非临床问卷')
    return item
  }
  post('/survey/drafts', union, ({ user, body: b }) =>
    tx(() => {
      const prev = b.id ? draft(user, b.id) : null
      if (prev && prev.rev !== b.rev) fail(409, '草稿已有更新，请刷新后编辑')
      if (b.sourceTemplate) template(b.sourceTemplate)
      if (!Array.isArray(b.questions) || b.questions.length < 2 || b.questions.length > 10)
        fail(400, '请设置 2 至 10 项支持需求')
      const questions = b.questions.map((q) => text(q, 80))
      if (new Set(questions).size !== questions.length) fail(400, '请移除重复题目')
      const data = {
        title: text(b.title, 40),
        purpose: text(b.purpose, 160),
        questions,
        group: text(b.group, 140),
        tip: text(b.tip, 140),
        audience: '定向部门员工',
        source: '工会自编岗位需求问卷',
        license: '仅供内部使用',
        category: '岗位支持',
        scoring,
        version: '简体中文 ' + ((prev?.rev || 0) + 1) + '.0',
        status: '可用 · 非临床',
      }
      if (
        /WHO[- ]?5|WHOQOL|PHQ[- ]?9|GAD[- ]?7|病历|身份证|诊断|量表|自杀|抑郁症|焦虑症|精神病/i.test(
          JSON.stringify([data.title, data.purpose, data.questions, data.tip, data.group]),
        )
      ) {
        fail(400, '这里只能创建非临床岗位调研，禁止收集个人敏感信息或改编标准量表')
      }
      const id = prev?.id || randomUUID()
      run(
        `INSERT INTO sv_drafts VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      rev=excluded.rev,data=excluded.data,updated=excluded.updated`,
        id,
        user.id,
        (prev?.rev || 0) + 1,
        JSON.stringify(data),
        Date.now(),
      )
      audit(user.id, 'survey.draft')
      return draft(user, id)
    }),
  )

  post('/survey/publish', union, ({ user, body: b }) =>
    tx(() => {
      if (b.confirm !== true) fail(400, '请预览并确认发布')
      const data = b.draft ? draft(user, b.draft) : template(b.template)
      if (b.draft && data.rev !== b.rev) fail(409, '草稿已变更，请重新预览')
      if (!Array.isArray(b.depts) || !b.depts.length || b.depts.some((d) => !departments.includes(d)))
        fail(400, '请选择目标部门')
      const now = Date.now()
      if (!Number.isSafeInteger(b.ends) || b.ends <= now || b.ends > now + 90 * day)
        fail(400, '截止时间须在未来 90 天内')
      if (![1, 2, 3, 4].includes(b.periods)) fail(400, '可安排 1 至 4 个季度')
      const schedule = randomUUID()
      const ids = []
      let prevEnd = now
      // Freeze every period at once. Restarts only have to reconcile pending sends and closures.
      for (let offset = 0; offset < b.periods; ++offset) {
        const period = quarter(now, offset)
        const starts = Math.max(prevEnd, period.start)
        const ends = offset ? Math.min(starts + (b.ends - now), quarter(now, offset + 1).start) : b.ends
        if (ends <= starts) fail(400, '两个季度时间重叠，请缩短首期时长')
        for (const dept of new Set(b.depts))
          ids.push(makeBatch(schedule, period.label, dept, data, starts, ends))
        prevEnd = ends
      }
      due(now)
      audit(user.id, 'survey.publish')
      return { schedule, ids }
    }),
  )
  function entryData(entry) {
    const data = JSON.parse(entry.data)
    const answers = JSON.parse(open(entry.answers))
    const score = entry.submitted ? answers.reduce((a, b) => a + b, 0) : null
    return {
      id: entry.id,
      batch: entry.batch,
      data,
      answers,
      rev: entry.rev,
      score,
      submitted: entry.submitted,
      updated: entry.updated,
      support: invitation(data, score, entry.submitted),
    }
  }
  function owned(user, id) {
    const e = one('SELECT * FROM sv_entries WHERE id=? AND owner=?', text(id), ownerOf(user))
    if (!e) missing()
    return e
  }
  get('/survey/entry/:id', employee, ({ user, params }) => entryData(owned(user, params.id)))
  function activeBatch(user, batch, now) {
    const row = one(
      'SELECT * FROM sv_batches WHERE id=? AND starts<=? AND ends>? AND closed=0 AND dept=?',
      text(batch),
      now,
      now,
      user.dept,
    )
    if (!row) missing()
    return row
  }
  function write(user, b, at = Date.now(), silent = false) {
    const owner = ownerOf(user)
    const prior = b.id ? owned(user, b.id) : null
    if (prior?.submitted) {
      if (b.submit && b.confirm) return entryData(prior)
      fail(409, '已提交的答卷不能修改')
    }
    const batch = prior ? prior.batch : b.batch || null
    const source = batch ? activeBatch(user, batch, at) : null
    const data = prior ? JSON.parse(prior.data) : source ? JSON.parse(source.data) : template(b.template)
    const old =
      prior ||
      (batch
        ? one('SELECT * FROM sv_entries WHERE owner=? AND batch=?', owner, batch)
        : one(
            'SELECT * FROM sv_entries WHERE owner=? AND template=? AND batch IS NULL AND submitted IS NULL',
            owner,
            data.id,
          ))
    if (old?.submitted && b.submit && b.confirm) return entryData(old)
    if (old && (old.submitted || b.rev !== old.rev || b.id !== old.id))
      fail(409, '答卷有新进度，请刷新后继续')
    if (b.submit && b.confirm !== true) fail(400, '请核对答案后确认提交')
    if (
      !Array.isArray(b.answers) ||
      b.answers.length !== data.questions.length ||
      b.answers.some(
        (n) => !((n === null && !b.submit) || (Number.isInteger(n) && n >= 0 && n < rating.length)),
      )
    )
      fail(400, '请检查每一项选择')
    const id = old?.id || randomUUID()
    run(
      `INSERT INTO sv_entries VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      answers=excluded.answers,rev=excluded.rev,updated=excluded.updated,submitted=excluded.submitted`,
      id,
      owner,
      batch,
      data.id,
      JSON.stringify(data),
      seal(JSON.stringify(b.answers)),
      (old?.rev || 0) + 1,
      at,
      b.submit ? at : null,
    )
    if (b.submit && !silent) notifyPrivate(user.id)
    return entryData(owned(user, id))
  }
  post('/survey/entry', employee, ({ user, body }) => tx(() => write(user, body)))
  post('/survey/remove/:id', employee, ({ user, params }) =>
    tx(() => {
      const item = owned(user, params.id)
      if (item.submitted && item.batch) fail(409, '请保留已提交的定向答卷，以免影响汇总口径')
      run('DELETE FROM sv_entries WHERE id=?', item.id)
      return { ok: true }
    }),
  )

  function report(user, id) {
    const row = one('SELECT * FROM sv_batches WHERE id=? AND closed=1 AND aggregate IS NOT NULL', text(id))
    if (!row || !scope(user, row.dept)) missing()
    return row
  }
  function actions(batch) {
    return all(
      `SELECT a.id, a.title, a.metric,a.due,a.review,a.completed,a.owner,u.name
      FROM sv_actions a JOIN users u ON a.owner=u.id WHERE a.batch=? ORDER BY a.due`,
      batch,
    )
  }
  get('/survey/report/:id', managers, ({ user, params }) => {
    const r = report(user, params.id)
    const trend = all(
      `SELECT period,aggregate FROM sv_batches WHERE dept=? AND signature=? AND starts<=?
      AND aggregate IS NOT NULL AND closed=1 ORDER BY starts DESC LIMIT 8`,
      r.dept,
      r.signature,
      r.starts,
    )
      .map((p) => ({ period: p.period, avg: JSON.parse(p.aggregate).avg }))
      .reverse()
    return {
      id: r.id,
      period: r.period,
      dept: r.dept,
      starts: r.starts,
      ends: r.ends,
      data: JSON.parse(r.data),
      ...JSON.parse(r.aggregate),
      trend,
      threshold,
      actions: actions(r.id),
      owners: reportRecipients(r.dept),
    }
  })
  post('/survey/actions', managers, ({ user, body: b }) =>
    tx(() => {
      const r = report(user, b.batch)
      if (!reportRecipients(r.dept).some((p) => p.id === b.owner)) fail(400, '请选择本单位负责人或工会管理员')
      if (!Number.isSafeInteger(b.due) || b.due <= Date.now() || b.due > Date.now() + day * 730)
        fail(400, '复盘时间须在未来两年内')
      const title = text(b.title, 100)
      if (one('SELECT id FROM sv_actions WHERE batch=? AND title=?', r.id, title))
        fail(409, '本报告已存在同名事项')
      const id = randomUUID()
      run(
        'INSERT INTO sv_actions(id,batch,title,owner,due,metric) VALUES(?,?,?,?,?,?)',
        id,
        r.id,
        title,
        b.owner,
        b.due,
        text(b.metric, 160),
      )
      notifyPrivate(b.owner)
      audit(user.id, 'survey.action')
      return { id }
    }),
  )
  post('/survey/review/:id', managers, ({ user, params, body: b }) =>
    tx(() => {
      const a = one('SELECT * FROM sv_actions WHERE id=? AND owner=?', params.id, user.id)
      if (!a) missing()
      const r = report(user, a.batch)
      if (a.completed) fail(409, '复盘已完成')
      run('UPDATE sv_actions SET review=?,completed=? WHERE id=?', text(b.review, 400), Date.now(), a.id)
      for (const u of reportRecipients(r.dept)) if (u.id !== user.id) notifyPrivate(u.id)
      audit(user.id, 'survey.review')
      return { ok: true }
    }),
  )
  get('/survey/list', [...employee, ...managers], ({ user }) => {
    tick()
    const base = { threshold, rating }
    if (user.role === 'employee') {
      const mine = all('SELECT * FROM sv_entries WHERE owner=? ORDER BY updated DESC', ownerOf(user)).map(
        (row) => ({
          id: row.id,
          batch: row.batch,
          title: JSON.parse(row.data).title,
          template: row.template,
          submitted: row.submitted,
          updated: row.updated,
        }),
      )
      const invitations = all(
        'SELECT id,data,period,ends FROM sv_batches WHERE dept=? AND invited=1 AND closed=0 ORDER BY ends',
        user.dept,
      ).map((r) => ({ id: r.id, period: r.period, ends: r.ends, data: JSON.parse(r.data) }))
      return { ...base, library, invitations, mine }
    }
    const rows =
      user.role === 'union'
        ? all('SELECT * FROM sv_batches ORDER BY starts DESC,dept')
        : all(
            'SELECT * FROM sv_batches WHERE dept=? AND aggregate IS NOT NULL ORDER BY starts DESC',
            user.dept,
          )
    const batches = rows.map((r) => {
      const data = JSON.parse(r.data)
      const state = r.aggregate ? '已出报告' : r.closed ? '已保护' : r.invited ? '收集中' : '已安排'
      return {
        id: r.id,
        title: data.title,
        version: data.version,
        dept: r.dept,
        state,
        period: r.period,
        starts: r.starts,
        ends: r.ends,
        ...(r.aggregate && {
          n: JSON.parse(r.aggregate).n,
          avg: JSON.parse(r.aggregate).avg,
          actions: actions(r.id),
        }),
      }
    })
    if (user.role === 'leader') return { ...base, batches }
    const drafts = all('SELECT * FROM sv_drafts WHERE owner=? ORDER BY updated DESC', user.id).map((r) => ({
      ...JSON.parse(r.data),
      id: r.id,
      rev: r.rev,
    }))
    return { ...base, batches, drafts, library, pending, departments }
  })

  return {
    tick,
    summary(user) {
      if (user.role !== 'union') fail(403, '无权访问组织数据')
      const activeSurveys = one(
        'SELECT COUNT(*) n FROM sv_batches WHERE starts<=? AND ends>?',
        Date.now(),
        Date.now(),
      ).n
      const reportCount = one('SELECT COUNT(*) n FROM sv_batches WHERE aggregate IS NOT NULL').n
      const openActions = one('SELECT COUNT(*) n FROM sv_actions WHERE completed IS NULL').n

      const changes = all(`WITH ranked AS (
        SELECT dept,signature,data,period,aggregate,starts,ROW_NUMBER() OVER (PARTITION BY dept,signature ORDER BY starts DESC) AS seq
        FROM sv_batches WHERE closed=1 AND aggregate IS NOT NULL
      ) SELECT a.dept,a.period,a.data,a.aggregate,b.period AS prior,b.aggregate AS baseline
        FROM ranked a JOIN ranked b ON a.dept=b.dept AND a.signature=b.signature AND b.seq=2
        WHERE a.seq=1 ORDER BY a.starts DESC,a.dept LIMIT 10`).map((r) => ({
        dept: r.dept,
        period: r.period,
        prior: r.prior,
        title: JSON.parse(r.data).title,
        avg: JSON.parse(r.aggregate).avg,
        baseline: JSON.parse(r.baseline).avg,
      }))
      return { activeSurveys, reportCount, openActions, threshold, changes, ...care.summary() }
    },
    seed() {
      if (!demo || one('SELECT id FROM sv_batches LIMIT 1')) return
      tx(() => {
        const now = Date.now()
        const schedule = randomUUID()
        const data = library[0]
        for (const [i, dept] of departments.entries()) {
          const people = all(
            "SELECT id FROM users WHERE active=1 AND dept=? AND role='employee' ORDER BY id",
            dept,
          )
          for (let q = -2; q <= 0; q++) {
            const { start, label } = quarter(now, q)
            const ends = q === 0 ? now + day * 7 : start + day * 14
            const batch = makeBatch(schedule, label, dept, data, start, ends)
            const count = q === 0 ? 0 : i === 4 && q === -1 ? 4 : 7 + i
            for (const [index, u] of people.slice(0, count).entries()) {
              const answers = [
                (index + i) % 4,
                (index * 3 + i + 1) % 4,
                ((index + i) % 3) + (q === -1 ? 1 : 0),
              ]
              write(
                { ...u, dept },
                { batch, answers, submit: true, confirm: true },
                start + day + index * 60000,
                true,
              )
            }
            if (i === 0 && q !== 0) {
              const leader = one("SELECT id FROM users WHERE role='leader' AND dept=?", dept)
              if (leader)
                run(
                  'INSERT INTO sv_actions VALUES(?,?,?,?,?,?,?,?)',
                  randomUUID(),
                  batch,
                  q === -1 ? '试行班后免打扰时段' : '交接单加入接手人',
                  leader.id,
                  q === -1 ? now + day * 10 : start + day * 30,
                  q === -1 ? '两周后对照非值班群消息量' : '随机抽看十张去标识交接单',
                  q === -1 ? null : '已完成抽看，十张交接单均写明接手岗位。',
                  q === -1 ? null : start + day * 29,
                )
            }
          }
        }
        due(now, true)
        care.seed()
      })
    },
  }
}
