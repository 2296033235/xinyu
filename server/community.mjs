import { randomInt, randomUUID } from 'node:crypto'

// No actor, timestamp or insertion sequence in the anonymous ballot and feedback tables.
// Owner proofs are scoped to a single object, so a read-only export cannot link authors.
function schema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cm_notes (
      id TEXT PRIMARY KEY, parent TEXT REFERENCES cm_notes(id), owner TEXT NOT NULL,
      body TEXT NOT NULL, day TEXT NOT NULL, state TEXT NOT NULL DEFAULT '待回应',
      hidden INTEGER NOT NULL DEFAULT 0, reply TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS cm_threads ON cm_notes(parent, hidden);
    CREATE TABLE IF NOT EXISTS cm_stars (
      note TEXT REFERENCES cm_notes(id), proof TEXT, PRIMARY KEY(note,proof)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS cm_flags (
      id TEXT PRIMARY KEY, note TEXT REFERENCES cm_notes(id), proof TEXT NOT NULL,
      reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT '待处理', UNIQUE(note,proof)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS cm_polls (
      id TEXT PRIMARY KEY, note TEXT REFERENCES cm_notes(id), title TEXT NOT NULL,
      options TEXT NOT NULL, dept TEXT NOT NULL, ends INTEGER NOT NULL,
      named INTEGER NOT NULL, multi INTEGER NOT NULL, visibility TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cm_eligibility (
      poll TEXT REFERENCES cm_polls(id), proof TEXT, PRIMARY KEY(poll,proof)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS cm_ballots (
      poll TEXT REFERENCES cm_polls(id), id TEXT, choices TEXT NOT NULL,
      voter TEXT, PRIMARY KEY(poll,id)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS cm_events (
      id TEXT PRIMARY KEY, poll TEXT UNIQUE REFERENCES cm_polls(id),
      title TEXT NOT NULL, body TEXT NOT NULL, dept TEXT NOT NULL,
      place TEXT NOT NULL, starts INTEGER NOT NULL, minutes INTEGER NOT NULL,
      seats INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT '草稿', code TEXT,
      summary TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS cm_signups (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL REFERENCES cm_events(id),
      employee TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('已报名','候补中','已签到')),
      responded INTEGER NOT NULL DEFAULT 0, UNIQUE(event,employee)
    );
    CREATE INDEX IF NOT EXISTS cm_queue ON cm_signups(event,status,seq);
    CREATE TABLE IF NOT EXISTS cm_feedback (
      event TEXT REFERENCES cm_events(id), id TEXT, stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
      body TEXT NOT NULL, PRIMARY KEY(event,id)
    ) WITHOUT ROWID;
  `)
}

const visibility = ['范围内全员', '仅投票人', '仅工会']
const progress = ['待回应', '已回应', '办理中', '已落实', '暂缓']
const flagReasons = ['涉及个人信息', '攻击或歧视', '广告或刷屏', '其他不当内容']
const now = Date.now
const day = () => new Date(now() + 8 * 3600_000).toISOString().slice(0, 10)
const uuid = randomUUID

export default function register(ctx) {
  const { db, get, post, tx, fail, notify, audit, digest, departments } = ctx
  const check = (condition, message, status = 400) => {
    if (!condition) fail(status, message)
  }
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const count = (sql, ...args) => one('SELECT COUNT(*) AS n FROM ' + sql, ...args).n
  const admin = (user) => check(user.role === 'union', '仅限工会管理员', 403)
  const scope = ['全公司', ...departments]
  const proof = (op, id, user) => digest(JSON.stringify(['community', op, id, user.id]))
  const allowed = (item, user) => user.role === 'union' || item.dept === '全公司' || item.dept === user.dept
  const exists = (x) => {
    check(x, '该内容已移除或不在可见范围内', 404)
    return x
  }
  schema(db)
  function content(value, max = 300, min = 1) {
    const v = typeof value === 'string' ? value.trim() : ''
    check(v.length >= min && v.length <= max, `请输入 ${min} 到 ${max} 个字符`)
    check(
      !/(?:\d[\s\-()]*){7}|[\w.\-]+\s*@\s*[\w.\-]+|https?:\/\//i.test(v.normalize('NFKC')),
      '请先移除联系方式、工单号、链接等个人线索',
    )
    return v
  }
  function number(value, min, max) {
    check(Number.isSafeInteger(value) && value >= min && value <= max, `请输入 ${min} 至 ${max} 的整数`)
    return value
  }
  function future(value) {
    check(
      Number.isSafeInteger(value) && value > now() && value < now() + 2 * 366 * 86400_000,
      '请选择两年内的未来时间',
    )
    return value
  }
  function item(values, value) {
    check(values.includes(value), '请选择有效选项')
    return value
  }
  function requiredId(value) {
    check(typeof value === 'string' && /^[\da-f-]{36}$/.test(value), '记录不存在', 404)
    return value
  }

  const employee = ['employee']
  const union = ['union']
  const audience = ['employee', 'union']
  const publicStages = ['报名中', '签到中', '已结束', '已复盘', '已取消']
  const visibleNotes = `SELECT a.* FROM cm_notes a LEFT JOIN cm_notes b ON b.id=a.parent
      WHERE a.hidden=0 AND (a.parent IS NULL OR b.hidden=0)`
  const note = (id) => exists(one(visibleNotes + ' AND a.id=?', requiredId(id)))
  function rootNote(id) {
    const n = note(id)
    check(n.parent === null, '请从原心愿发起操作')
    return n
  }
  function remove(n) {
    // Content removal also clears author proof and descendants of a deleted thread.
    run("UPDATE cm_notes SET body='',owner='',hidden=1,reply='' WHERE id=? OR parent=?", n.id, n.id)
    run('DELETE FROM cm_stars WHERE note IN (SELECT id FROM cm_notes WHERE id=? OR parent=?)', n.id, n.id)
    run(
      "UPDATE cm_flags SET status='已移除' WHERE status='待处理' AND note IN (SELECT id FROM cm_notes WHERE id=? OR parent=?)",
      n.id,
      n.id,
    )
  }
  function write(path, roles, fn) {
    post('/community/' + path, roles, ({ user, body }) =>
      tx(() => {
        const result = fn(user, body || {})
        audit(roles === employee ? null : user.id, 'community.' + path)
        return result ?? { ok: true }
      }),
    )
  }
  function createNote(user, b) {
    const id = uuid()
    const parent = b.parent ? rootNote(b.parent).id : null
    const body = content(b.body, parent ? 180 : 350)
    run(
      'INSERT INTO cm_notes(id,parent,owner,body,day) VALUES(?,?,?,?,?)',
      id,
      parent,
      proof('owner', id, user),
      body,
      day(),
    )
    return { id }
  }
  write('note', employee, createNote)
  write('delete', employee, (user, b) => {
    const n = note(b.id)
    check(n.owner === proof('owner', n.id, user), '只能移除自己的内容', 403)
    remove(n)
  })
  function like(user, b) {
    const id = rootNote(b.id).id
    const token = proof('star', id, user)
    check(typeof b.like === 'boolean', '请选择点赞或取消点赞')
    if (b.like) run('INSERT OR IGNORE INTO cm_stars(note,proof) VALUES(?,?)', id, token)
    else run('DELETE FROM cm_stars WHERE note=? AND proof=?', id, token)
  }
  write('like', employee, like)
  function flag(user, b) {
    const n = note(b.id)
    check(n.owner !== proof('owner', n.id, user), '不能举报自己的内容')
    const result = run(
      'INSERT OR IGNORE INTO cm_flags(id,note,proof,reason) VALUES(?,?,?,?)',
      uuid(),
      n.id,
      proof('flag', n.id, user),
      item(flagReasons, b.reason),
    )
    check(result.changes, '已经收到这条举报，请勿重复提交', 409)
  }
  write('flag', employee, flag)
  write('moderate', union, (user, b) => {
    const ids = b.ids
    check(Array.isArray(ids) && ids.length && ids.length <= 100, '每次可处理 1 至 100 条举报')
    const action = item(['保留', '移除'], b.action)
    const items = [...new Set(ids)].map((id) =>
      exists(one("SELECT note FROM cm_flags WHERE id=? AND status='待处理'", requiredId(id))),
    )
    for (const { note: id } of items) {
      if (action === '移除') {
        const n = one(visibleNotes + ' AND a.id=?', id)
        if (n) remove(n)
      } else run("UPDATE cm_flags SET status='已保留' WHERE note=? AND status='待处理'", id)
    }
  })
  function reply(user, b) {
    const n = rootNote(b.id)
    run(
      'UPDATE cm_notes SET state=?,reply=? WHERE id=?',
      item(progress.slice(1), b.state),
      content(b.reply, 400),
      n.id,
    )
  }
  write('reply', union, reply)

  function pollFor(id, user) {
    const p = one('SELECT * FROM cm_polls WHERE id=?', requiredId(id))
    return exists(p && allowed(p, user) && p)
  }
  function createPoll(user, b) {
    const id = uuid()
    const noteId = b.note ? rootNote(b.note).id : null
    const title = content(b.title, 100)
    check(Array.isArray(b.options) && b.options.length >= 2 && b.options.length <= 8, '请填写 2 至 8 个选项')
    const options = b.options.map((x) => content(x, 80))
    check(new Set(options).size === options.length, '请移除重复选项')
    check(typeof b.named === 'boolean' && typeof b.multi === 'boolean', '请确认投票方式')
    run(
      'INSERT INTO cm_polls(id,note,title,options,dept,ends,named,multi,visibility) VALUES(?,?,?,?,?,?,?,?,?)',
      id,
      noteId,
      title,
      JSON.stringify(options),
      item(scope, b.dept),
      future(b.ends),
      +b.named,
      +b.multi,
      item(visibility, b.visibility),
    )
    if (noteId) run("UPDATE cm_notes SET state='办理中' WHERE id=?", noteId)
    return { id }
  }
  write('poll', union, createPoll)
  function vote(user, b) {
    const p = pollFor(b.id, user)
    check(p.ends > now(), '本轮投票已截止', 409)
    check(!p.named || b.confirm === true, '本轮为实名投票，请确认身份可见')
    const { choices } = b
    const n = JSON.parse(p.options).length
    check(
      Array.isArray(choices) &&
        choices.length > 0 &&
        choices.length <= (p.multi ? n : 1) &&
        choices.every((c) => Number.isInteger(c) && c >= 0 && c < n) &&
        new Set(choices).size === choices.length,
      '请选择有效选项',
    )
    const token = proof('vote', p.id, user)
    const result = run('INSERT OR IGNORE INTO cm_eligibility(poll,proof) VALUES(?,?)', p.id, token)
    check(result.changes, '每人只能投票一次', 409)
    run(
      'INSERT INTO cm_ballots(poll,id,choices,voter) VALUES(?,?,?,?)',
      p.id,
      uuid(),
      JSON.stringify([...choices].sort()),
      p.named ? user.id : null,
    )
  }
  write('vote', employee, vote)
  write('close', union, (user, b) => {
    const p = pollFor(b.id, user)
    check(p.ends > now(), '本轮投票已截止', 409)
    run('UPDATE cm_polls SET ends=? WHERE id=?', now(), p.id)
  })
  function tally(p, isNamedViewer) {
    const rows = all(
      `SELECT b.choices,u.name FROM cm_ballots b LEFT JOIN users u ON u.id=b.voter WHERE b.poll=?`,
      p.id,
    )
    const counts = JSON.parse(p.options).map(() => 0)
    const voters = []
    for (const row of rows) {
      const choices = JSON.parse(row.choices)
      choices.forEach((c) => counts[c]++)
      if (isNamedViewer && p.named) voters.push({ name: row.name || '已停用账号', choices })
    }
    return { counts, total: rows.length, ...(isNamedViewer && p.named ? { voters } : {}) }
  }

  function eventFor(id, user) {
    const e = one('SELECT * FROM cm_events WHERE id=?', requiredId(id))
    return exists(e && allowed(e, user) && (user.role === 'union' || publicStages.includes(e.stage)) && e)
  }
  function eventData(b) {
    return [
      content(b.title, 100),
      content(b.description, 3000),
      item(scope, b.dept),
      content(b.place, 100),
      future(b.starts),
      number(b.minutes, 5, 720),
      number(b.capacity, 1, 5000),
    ]
  }
  function createEvent(user, b) {
    admin(user)
    const id = uuid()
    let pollId = null
    if (b.poll) {
      const p = pollFor(b.poll, user)
      check(p.ends <= now(), '投票结束后才能生成活动', 409)
      check(!one('SELECT id FROM cm_events WHERE poll=?', p.id), '该投票已转为活动，请在活动中查找', 409)
      check(b.dept === p.dept, '活动需沿用投票范围')
      const { counts, total } = tally(p, false)
      check(total > 0, '尚无选票，请另行创建活动')
      check(
        counts[b.choice] === Math.max(...counts) && Number.isInteger(b.choice),
        '请确认本次得票最多的选项',
      )
      pollId = p.id
    }
    const values = eventData(b)
    run(
      'INSERT INTO cm_events(id,poll,title,body,dept,place,starts,minutes,seats) VALUES(?,?,?,?,?,?,?,?,?)',
      id,
      pollId,
      ...values,
    )
    return { id, title: values[0], stage: '草稿' }
  }
  write('event', union, createEvent)
  const registration = (e, user) =>
    one('SELECT * FROM cm_signups WHERE event=? AND employee=?', e.id, user.id)
  const reserved = (id) => count("cm_signups WHERE event=? AND status!='候补中'", id)
  const enrolled = (e, user) => exists(registration(e, user))
  const updateNotice = (e, title) => {
    for (const { employee: id } of all('SELECT employee FROM cm_signups WHERE event=?', e.id)) {
      notify(id, title, '请前往关爱活动查看最新安排。', 'events')
    }
  }
  function promote(e) {
    const available = e.seats - reserved(e.id)
    if (available <= 0) return
    // Defensive recheck in case a department or employment status changed since enrolment.
    const queue = all(
      `SELECT s.seq,s.employee,u.dept,u.active,u.role FROM cm_signups s
      LEFT JOIN users u ON u.id=s.employee WHERE s.event=? AND s.status='候补中' ORDER BY s.seq`,
      e.id,
    )
    let added = 0
    for (const candidate of queue) {
      if (added >= available) break
      if (!candidate.active || candidate.role !== 'employee' || !allowed(e, candidate)) {
        run('DELETE FROM cm_signups WHERE seq=?', candidate.seq)
        continue
      }
      run("UPDATE cm_signups SET status='已报名' WHERE seq=?", candidate.seq)
      notify(
        candidate.employee,
        '候补已转为正式报名',
        '请前往关爱活动确认时间和地点。如无法参加，请及时取消。',
        'events',
      )
      added++
    }
  }
  function checkVersion(e, b) {
    check(e.version === b.version, '活动已有新安排，请刷新后再操作', 409)
  }
  function edit(user, b) {
    const e = eventFor(b.id, user)
    checkVersion(e, b)
    check(['草稿', '报名中'].includes(e.stage), '当前阶段不能修改活动', 409)
    if (e.poll || e.stage === '报名中') check(b.dept === e.dept, '不能更改参与范围')
    check(b.capacity >= reserved(e.id), '名额不能低于已报名人数', 409)
    const values = eventData(b)
    run(
      `UPDATE cm_events SET title=?,body=?,dept=?,place=?,starts=?,minutes=?,seats=?,version=version+1 WHERE id=?`,
      ...values,
      e.id,
    )
    if (e.stage === '报名中') {
      updateNotice(e, '已报名或候补的活动有变更')
      promote({ ...e, seats: b.capacity })
    }
  }
  write('edit', union, edit)
  function transition(user, b) {
    const e = eventFor(b.id, user)
    checkVersion(e, b)
    const next = item(
      {
        草稿: ['待审核'],
        待审核: ['草稿', '报名中'],
        报名中: ['签到中', '已取消'],
        签到中: ['已结束'],
        已结束: ['已复盘'],
      }[e.stage] || [],
      b.stage,
    )
    if (next === '报名中') {
      check(e.starts > now(), '活动时间已过，请退回修改', 409)
      check(e.place !== '地点待定', '请先退回草稿填写地点')
    }
    const code = next === '签到中' ? String(randomInt(100000, 1000000)) : null
    const summary = next === '已复盘' ? content(b.summary, 600) : ''
    run(
      'UPDATE cm_events SET stage=?,code=?,summary=?,version=version+1 WHERE id=?',
      next,
      code,
      summary,
      e.id,
    )
    if (next === '已取消') updateNotice(e, '活动已取消，名额已释放')
    if (next === '签到中') updateNotice(e, '活动已开放现场签到')
    if (next === '已结束') updateNotice(e, '活动已结束，欢迎留下反馈')
    if (next === '已复盘' && e.poll) {
      run(
        "UPDATE cm_notes SET state='已落实' WHERE id=(SELECT note FROM cm_polls WHERE id=?) AND hidden=0",
        e.poll,
      )
    }
  }
  write('stage', union, transition)
  function signup(user, b) {
    const e = eventFor(b.id, user)
    check(e.stage === '报名中', '当前不在报名期', 409)
    check(!registration(e, user), '你已经提交过报名', 409)
    const status = reserved(e.id) < e.seats ? '已报名' : '候补中'
    run('INSERT INTO cm_signups(event,employee,status) VALUES(?,?,?)', e.id, user.id, status)
    return { status }
  }
  write('signup', employee, signup)
  write('withdraw', employee, (user, b) => {
    const e = eventFor(b.id, user)
    check(e.stage === '报名中', '报名已截止，无法再取消', 409)
    const person = enrolled(e, user)
    run('DELETE FROM cm_signups WHERE seq=?', person.seq)
    if (person.status === '已报名') promote(e)
  })
  function checkin(user, b) {
    const e = eventFor(b.id, user)
    check(e.stage === '签到中', '请等现场工作人员开放签到', 409)
    const person = enrolled(e, user)
    check(person.status === '已报名', '仅未签到的正式报名者可签到', 409)
    check(typeof b.code === 'string' && b.code === e.code, '签到码无效，请向现场工作人员确认')
    run("UPDATE cm_signups SET status='已签到' WHERE seq=?", person.seq)
  }
  write('checkin', employee, checkin)
  function feedback(user, b) {
    const e = eventFor(b.id, user)
    check(e.stage === '已结束', '当前无法提交反馈', 409)
    const person = enrolled(e, user)
    check(person.status === '已签到' && !person.responded, '仅已签到者可评价一次', 409)
    run('UPDATE cm_signups SET responded=1 WHERE seq=?', person.seq)
    run(
      'INSERT INTO cm_feedback(event,id,stars,body) VALUES(?,?,?,?)',
      e.id,
      uuid(),
      number(b.stars, 1, 5),
      content(b.body || '', 180, 0),
    )
  }
  write('feedback', employee, feedback)
  function list({ user }) {
    const manager = user.role === 'union'
    const notes = all(visibleNotes + ' ORDER BY a.rowid DESC')
    const likes = new Map(
      all('SELECT note,COUNT(*) AS total FROM cm_stars GROUP BY note').map((x) => [x.note, x.total]),
    )
    const starred = db.prepare('SELECT 1 FROM cm_stars WHERE note=? AND proof=?')
    const reported = db.prepare('SELECT 1 FROM cm_flags WHERE note=? AND proof=?')
    const wishes = new Map()
    const decorate = ({ id, body, owner, day }) => ({
      id,
      body,
      day,
      mine: !manager && owner === proof('owner', id, user),
      flagged: !manager && !!reported.get(id, proof('flag', id, user)),
    })
    for (const n of notes) {
      if (!n.parent)
        wishes.set(n.id, {
          ...decorate(n),
          likes: likes.get(n.id) || 0,
          liked: !manager && !!starred.get(n.id, proof('star', n.id, user)),
          state: n.state,
          reply: n.reply,
          comments: [],
        })
    }
    for (const n of notes.reverse()) if (n.parent) wishes.get(n.parent)?.comments.push(decorate(n))
    const flags = manager
      ? all(`SELECT f.id,f.note,f.reason,f.status,n.body,n.parent
      FROM cm_flags f JOIN cm_notes n ON n.id=f.note WHERE f.status='待处理'`)
      : []
    const polls = all('SELECT * FROM cm_polls ORDER BY rowid DESC')
      .filter((p) => allowed(p, user))
      .map((p) => {
        const voted =
          !manager &&
          !!one('SELECT 1 FROM cm_eligibility WHERE poll=? AND proof=?', p.id, proof('vote', p.id, user))
        const closed = p.ends <= now()
        const visible = manager || p.visibility === '范围内全员' || (p.visibility === '仅投票人' && voted)
        return {
          ...p,
          note: wishes.has(p.note) ? p.note : null,
          options: JSON.parse(p.options),
          named: !!p.named,
          multi: !!p.multi,
          voted,
          closed,
          results: closed && visible ? tally(p, manager) : null,
        }
      })
    const events = all('SELECT * FROM cm_events ORDER BY rowid DESC')
      .filter((e) => allowed(e, user) && (manager || publicStages.includes(e.stage)))
      .map((e) => {
        const person = !manager && registration(e, user)
        const cancelled = e.stage === '已取消'
        const feedback = manager
          ? one('SELECT COUNT(*) AS total,round(avg(stars),1) AS mean FROM cm_feedback WHERE event=?', e.id)
          : null
        return {
          ...e,
          code: manager ? e.code : undefined,
          signed: cancelled ? 0 : reserved(e.id),
          waiting: cancelled ? 0 : count("cm_signups WHERE event=? AND status='候补中'", e.id),
          attended: manager ? count("cm_signups WHERE event=? AND status='已签到'", e.id) : undefined,
          mine: !cancelled && person ? person.status : null,
          position:
            person && person.status === '候补中' && !cancelled
              ? count("cm_signups WHERE event=? AND status='候补中' AND seq<=?", e.id, person.seq)
              : null,
          responded: !!person?.responded,
          feedback: manager
            ? {
                total: feedback.total,
                mean: feedback.total >= 5 ? feedback.mean : null,
                notes:
                  feedback.total >= 5
                    ? all("SELECT body FROM cm_feedback WHERE event=? AND body!=''", e.id).map((x) => x.body)
                    : [],
              }
            : undefined,
        }
      })
    return { wishes: [...wishes.values()], polls, events, flags, scope, visibility, progress, flagReasons }
  }
  get('/community/list', audience, list)

  function summary(user) {
    admin(user)
    const publicEvents = "('报名中','签到中','已结束','已复盘')"
    const joined = 'cm_signups s JOIN cm_events e ON s.event=e.id WHERE e.stage IN ' + publicEvents
    return {
      wishes: count('cm_notes WHERE parent IS NULL AND hidden=0'),
      unanswered: count("cm_notes WHERE parent IS NULL AND hidden=0 AND state='待回应'"),
      reports: count("cm_flags WHERE status='待处理'"),
      polls: count('cm_polls WHERE ends>?', now()),
      drafts: count("cm_events WHERE stage IN ('草稿','待审核')"),
      openEvents: count("cm_events WHERE stage='报名中'"),
      events: count('cm_events WHERE stage IN ' + publicEvents),
      registrations: count(joined + " AND s.status!='候补中'"),
      waitlisted: count(joined + " AND s.status='候补中' AND e.stage='报名中'"),
      attended: count(joined + " AND s.status='已签到'"),
      feedback: count('cm_feedback'),
      asOf: now(),
    }
  }
  function draft(user, b) {
    return tx(() => {
      const result = createEvent(user, {
        title: b.title,
        description: b.description,
        capacity: b.capacity,
        minutes: b.minutes ?? 60,
        dept: b.dept || '全公司',
        place: b.place || '地点待定',
        starts: b.starts ?? now() + 7 * 86400_000,
      })
      audit(user.id, 'community.assisted_draft')
      return result
    })
  }
  function calendar(user) {
    if (!['employee', 'union'].includes(user.role)) return []
    return all(
      `SELECT e.id,e.title,e.starts,e.minutes,e.place,COALESCE(s.status,e.stage) AS status
      FROM cm_events e LEFT JOIN cm_signups s ON e.id=s.event AND s.employee=?
      WHERE e.stage IN ('报名中','签到中') AND ( ?=1 OR (s.employee IS NOT NULL AND e.dept IN ('全公司',?)))
      ORDER BY e.starts`,
      user.id,
      +(user.role === 'union'),
      user.dept,
    )
  }
  function seed() {
    if (!ctx.demo) return
    const u = { role: 'union', id: 'u01' }
    const people = all("SELECT id,dept,role FROM users WHERE role='employee' ORDER BY id LIMIT 20")
    if (people.length < 12) return
    const wish = (i, body) => createNote(people[i], { body }).id
    const comment = (i, parent, body) => createNote(people[i], { parent, body }).id
    const giveStars = (id, n) => people.slice(0, n).forEach((user) => like(user, { id, like: true }))
    const reserve = (id, n) => people.slice(0, n).forEach((user) => signup(user, { id }))
    const poll = (note, title, options, multi = false) =>
      createPoll(u, {
        note,
        title,
        options,
        multi,
        dept: '全公司',
        visibility: '范围内全员',
        named: false,
        ends: now() + 4 * 86400_000,
      }).id
    const advance = (id, stage, summary) =>
      transition(u, { id, stage, summary, version: eventFor(id, u).version })
    const open = (id) => {
      advance(id, '待审核')
      advance(id, '报名中')
    }
    const w1 = wish(8, '整天盯着屏幕，有没有不需要看手机、下楼就能参加的放松活动？')
    giveStars(w1, 11)
    const p1 = poll(w1, '午间留白，你想怎样离开屏幕？', ['梧桐树下散步', '楼下拉伸', '听一场小型音乐会'])
    people.slice(0, 11).forEach((x, i) => vote(x, { id: p1, choices: [i % 4 < 2 ? 0 : (i % 4) - 1] }))
    run('UPDATE cm_polls SET ends=? WHERE id=?', now() - 8 * 86400_000, p1)
    const e1 = createEvent(u, {
      poll: p1,
      choice: 0,
      title: '梧桐树下散步',
      description: '从园区西门出发，慢走一圈。手机留在口袋里，找一处平常没注意过的风景。',
      place: '西门花坛',
      starts: now() + 86400_000,
      dept: '全公司',
      capacity: 12,
      minutes: 20,
    }).id
    open(e1)
    reserve(e1, 10)
    advance(e1, '签到中')
    for (const x of people.slice(0, 9)) checkin(x, { id: e1, code: eventFor(e1, u).code })
    advance(e1, '已结束')
    const notes = [
      '沿途有树荫，很舒服。',
      '想再多走一小段。',
      '下次可以换到傍晚。',
      '集合点好找。',
      '很喜欢安静走路的环节。',
    ]
    people.slice(0, 8).forEach((x, i) => feedback(x, { id: e1, stars: i % 3 === 0 ? 4 : 5, body: notes[i] }))
    advance(e1, '已复盘', '有同事希望走得再久一点。下次增设傍晚慢走组，保留午间的短路线。')
    run('UPDATE cm_events SET starts=? WHERE id=?', now() - 6 * 86400_000, e1)
    run(
      'UPDATE cm_notes SET day=? WHERE id=?',
      new Date(now() - 12 * 86400_000).toISOString().slice(0, 10),
      w1,
    )
    const w2 = wish(10, '外出装维的同事常常赶不上中午的活动。能不能把有些场次放在傍晚，回站后也能参加？')
    reply(u, { id: w2, state: '办理中', reply: '这次把场地放到回站必经的休息区，并留出二十分钟签到时间。' })
    giveStars(w2, 15)
    const p2 = poll(w2, '回站后的半小时，想试试哪一种？', ['陶泥捏塑', '舒展肩颈', '桌上绿植'])
    people.slice(1, 12).forEach((x, i) => vote(x, { id: p2, choices: [i < 7 ? 0 : (i % 2) + 1] }))
    run('UPDATE cm_polls SET ends=? WHERE id=?', now() - 86400_000, p2)
    const e2 = createEvent(u, {
      poll: p2,
      choice: 0,
      title: '下班后，捏一只自己的小碗',
      description:
        '跟随陶艺老师揉泥、捏出碗形、压上纹理。材料已备好，穿方便清洗的衣服来就行。作品晾干后可带回。',
      place: '一楼职工之家',
      starts: now() + 3 * 86400_000,
      dept: '全公司',
      capacity: 12,
      minutes: 45,
    }).id
    open(e2)
    people.slice(1, 10).forEach((x) => signup(x, { id: e2 }))
    run(
      'UPDATE cm_notes SET day=? WHERE id=?',
      new Date(now() - 4 * 86400_000).toISOString().slice(0, 10),
      w2,
    )
    const w3 = wish(7, '想在值班室留一盏暖色阅读灯。夜里交接看记录的时候，可以少开一排顶灯。')
    giveStars(w3, 7)
    reply(u, { id: w3, state: '已回应', reply: '已和后勤约好周四看现场。我们会一起确认摆放位置和用电安全。' })
    const w4 = wish(4, '接完一通很难的电话，有时只想安静十分钟。希望午休能有个不用说话的小角落。')
    giveStars(w4, 13)
    comment(5, w4, '我也有同感。如果可以，希望能带着耳机自己待一会儿。')
    comment(11, w4, '走廊尽头那间有窗的小会议室，午休时通常空着。')
    reply(u, {
      id: w4,
      state: '办理中',
      reply: '我们准备试开一周午间安静室。请投票选出最实用的布置，结束后公布试用安排。',
    })
    const p4 = poll(
      w4,
      '午间安静室，你希望有些什么？',
      ['靠窗单人座', '低亮度阅读灯', '隔音耳罩', '轻柔的自然声'],
      true,
    )
    people.slice(1, 8).forEach((x, i) => vote(x, { id: p4, choices: [i % 3, 3] }))
    const w5 = wish(2, '每次做完夜间割接，回家时早餐店还没开。希望在休息区能留几份热乎的早饭。')
    giveStars(w5, 6)
    comment(8, w5, '如果能在前一晚预约，也能少一些浪费。')
    const mod = comment(6, w5, '闲置物品转让，感兴趣可以联系我。')
    flag(people[10], { id: mod, reason: '广告或刷屏' })
  }
  return { seed, summary, draft, calendar, tick() {} }
}
