import { parseSchedule } from './time.mjs'
import { randomUUID } from 'node:crypto'
import { examples, labels } from './curriculum.mjs'
import { jobs } from './roster.mjs'
import delivery from './delivery.mjs'
export default function studio(ctx) {
  const { db, tx, get, post, notify, audit, fail, departments, modules, ai, demo } = ctx
  const tick = delivery(ctx)
  db.exec(`CREATE TABLE IF NOT EXISTS courses(id TEXT PRIMARY KEY,author TEXT,doc TEXT,dept TEXT,state TEXT,rev INTEGER,at INTEGER,reviewer TEXT,note TEXT DEFAULT '');
 CREATE TABLE IF NOT EXISTS progress(course TEXT,uid TEXT,step INTEGER,answer TEXT,helpful INTEGER,at INTEGER,PRIMARY KEY(course,uid));`)
  const run = (q, ...a) => db.prepare(q).run(...a),
    rows = (q, ...a) => db.prepare(q).all(...a),
    one = (q, ...a) => db.prepare(q).get(...a)
  const union = ['union'],
    reviewer = (user) =>
      demo ? user.id === 'u02' : (process.env.XY_REVIEWERS || '').split(',').includes(user.id)
  const published = " WHERE state='已发布' AND (dept='全公司' OR dept=?)"
  const managerList = () =>
    rows(`SELECT c.*,count(p.uid) learners,sum(CASE WHEN step>=3 THEN 1 ELSE 0 END) completed,
 CASE WHEN count(p.helpful)>=5 THEN round(avg(p.helpful)*100) ELSE NULL END useful FROM courses c LEFT JOIN progress p ON c.id=p.course GROUP BY c.id ORDER BY c.at DESC`)
  const parse = (r) => ({ ...r, doc: JSON.parse(r.doc) })
  const stats = (user) => {
    if (user.role !== 'union') fail(403, '仅工会可用')
    const list = managerList()
    return {
      asOf: Date.now(),
      community: modules.community.summary(user),
      survey: modules.survey.summary(user),
      courses: {
        released: list.filter((c) => c.state === '已发布').length,
        review: list.filter((c) => c.state === '待审核').length,
        learners: list.reduce((s, c) => s + c.learners, 0),
        completed: list.reduce((s, c) => s + c.completed, 0),
      },
    }
  }
  const recent = (user) => {
    if (user.role !== 'employee') fail(403, '仅员工可用')
    const r = one(
      'SELECT doc,step FROM courses c JOIN progress p ON p.course=c.id AND p.uid=?' +
        published +
        ' AND step<3 ORDER BY p.at DESC LIMIT 1',
      user.id,
      user.dept,
    )
    return r ? { title: JSON.parse(r.doc).title, step: r.step } : null
  }
  function validate(doc) {
    const clean = {}
    for (const key of Object.keys(labels)) {
      const n = key === 'title' ? 70 : key === 'body' ? 1800 : 500
      if (typeof doc?.[key] !== 'string' || !doc[key].trim() || doc[key].length > n)
        fail(400, labels[key] + '需要填写，最多 ' + n + ' 字')
      clean[key] = doc[key].trim()
    }
    if (!jobs.includes(clean.job) || clean.good === clean.bad) fail(400, '请选择岗位并提供两个不同选项')
    return clean
  }
  get('/studio', union, ({ user }) => ({
    items: managerList().map(parse),
    labels,
    jobs,
    departments,
    reviewer: reviewer(user),
    demo,
  }))
  post('/studio/save', union, ({ user, body: b }) =>
    tx(() => {
      const doc = validate(b.doc),
        id = b.id || randomUUID()
      if (!['全公司', ...departments].includes(b.dept)) fail(400, '请选择范围')
      if (b.id) {
        if (
          !run(
            "UPDATE courses SET doc=?,dept=?,rev=rev+1,at=?,state='草稿',reviewer=NULL WHERE id=? AND rev=? AND state IN ('草稿','退回') AND author=?",
            JSON.stringify(doc),
            b.dept,
            Date.now(),
            id,
            b.rev,
            user.id,
          ).changes
        )
          fail(409, '仅可编辑本人最新草稿')
      } else
        run(
          "INSERT INTO courses(id,author,doc,dept,state,rev,at) VALUES (?,?,?,?,'草稿',1,?)",
          id,
          user.id,
          JSON.stringify(doc),
          b.dept,
          Date.now(),
        )
      audit(user.id, 'course.save')
      return { id }
    }),
  )
  post('/studio/:id/action', union, ({ user, params, body }) =>
    tx(() => {
      const r = one('SELECT * FROM courses WHERE id=?', params.id),
        next = body.next
      if (!r || r.rev !== body.rev) fail(409, '版本已变化，请刷新')
      const review = ['已审核', '退回'].includes(next)
      const ok =
        (next === '待审核' && r.state === '草稿' && r.author === user.id) ||
        (review && r.state === '待审核' && r.author !== user.id && reviewer(user)) ||
        (next === '已发布' && r.state === '已审核' && r.reviewer && r.reviewer !== r.author)
      if (!ok) fail(403, '需要由指定的独立审核人复核，并按流程发布')
      if (review && (!body.note?.trim() || body.note.length > 300)) fail(400, '请填写复核意见')
      run(
        'UPDATE courses SET state=?,rev=rev+1,at=?,reviewer=?,note=? WHERE id=?',
        next,
        Date.now(),
        review ? user.id : r.reviewer,
        review ? body.note : r.note,
        r.id,
      )
      if (next === '已发布')
        for (const u of rows(
          "SELECT id FROM users WHERE active=1 AND role='employee' AND (?='全公司' OR dept=?)",
          r.dept,
          r.dept,
        ))
          notify(u.id, '心灵课堂有更新', '一堂新课已开放，可自主安排时间学习。', 'learn')
      if (review) notify(r.author, '课程审核有更新', '请到内容工坊查看复核意见。', 'studio')
      audit(user.id, 'course.' + next)
    }),
  )
  post('/studio/export', union, async ({ user, body }) => {
    const doc = validate(body.doc)
    if (ctx.online) {
      audit(user.id, 'course.export')
      return { doc }
    }
    const data = await ctx.slides(doc)
    audit(user.id, 'course.export')
    return { data }
  })
  get('/learn', ['employee'], ({ user }) => ({
    items: rows(
      'SELECT c.id,c.doc,p.step,p.answer,p.helpful,p.at FROM courses c LEFT JOIN progress p ON p.course=c.id AND p.uid=?' +
        published +
        ' ORDER BY (p.step < 3) DESC, p.at DESC, c.at DESC',
      user.id,
      user.dept,
    )
      .map(parse)
      .map((r) => {
        const { script, group, poster, ...doc } = r.doc
        return { ...r, doc }
      }),
  }))
  post('/learn/:id', ['employee'], ({ user, params, body }) =>
    tx(() => {
      const r = one('SELECT * FROM courses' + published + ' AND id=?', user.dept, params.id)
      if (!r) fail(404, '找不到此课程')
      const p = one('SELECT * FROM progress WHERE course=? AND uid=?', r.id, user.id)
      const { step, answer, helpful } = body
      if (![1, 2, 3].includes(step) || step > (p?.step || 0) + 1 || step < (p?.step || 0))
        fail(409, '请重新读取学习进度')
      if (step === 2 && !['good', 'bad'].includes(answer)) fail(400, '请先作答')
      if (step === 3 && ![0, 1].includes(helpful)) fail(400, '请选择反馈')
      run(
        'INSERT OR REPLACE INTO progress VALUES(?,?,?,?,?,?)',
        r.id,
        user.id,
        step,
        step === 2 ? answer : p?.answer || null,
        step === 3 ? helpful : null,
        Date.now(),
      )
    }),
  )
  post('/studio/ask', union, async ({ user, body, signal }) => {
    const q = body.prompt
    if (typeof q !== 'string' || !q.trim() || q.length > 600) fail(400, '请用 600 字以内描述任务')
    if (/(谁|个人|某人|员工名单|姓名|电话号|原文|联系方式|私密|某位|聊天记录|排名|答卷|沙盘作品)/.test(q))
      fail(403, '仅提供组织汇总，无法检索个人信息')
    const generate = async (instruction, tokens) => {
      const raw = await ai(
        [
          {
            role: 'system',
            content:
              '你是工会内容编辑。使用简体中文。只输出一个 JSON 对象，所有值均为字符串。不得诊断、治疗、虚构内部数据、联系方式或已完成的操作。' +
              instruction,
          },
          { role: 'user', content: q },
        ],
        { json: true, maxTokens: tokens, signal },
      )
      try {
        return JSON.parse(raw)
      } catch {
        fail(502, '草稿结构不完整，请换一种说法重试')
      }
    }
    let tool
    if (/(提醒|推送|排程|定时发送)/.test(q)) tool = 'schedule'
    else if (
      /(多少|几份|统计|数量|汇总|数据|办理量|趋势|比例|报告数|完成率)/.test(q) &&
      !/(生成|拟定|设计|起草)/.test(q)
    )
      tool = 'stats'
    else if (/(课件|课程|微课|讲师稿|宣传图文|解压技巧)/.test(q)) tool = 'course'
    else if (/(活动|团辅)/.test(q)) tool = 'event'
    else {
      const intent = await generate(
        '选取一个工具，返回 {"tool":"stats|course|event|schedule|unknown"}，tool 取一个英文单词。查数字和趋势选 stats，创作课件、练习或宣传稿选 course，筹划团辅或活动选 event，定时提醒或推送选 schedule，其他选 unknown。',
        80,
      )
      tool = intent.tool
    }
    const job =
      jobs.find((j) => q.includes(j)) ||
      jobs.find((j) => new RegExp(j[0] + '.?' + j.slice(1)).test(q)) ||
      '客服'
    const dept = departments.find((d) => q.includes(d)) || '全公司'
    if (tool === 'stats') {
      const data = stats(user)
      const { community: c, survey: s, courses: l } = data
      const summary = [
        [/心愿/, '公开心愿 ' + c.wishes + ' 条，其中待回应 ' + c.unanswered + ' 条。'],
        [/报告|问卷/, '问卷收集中 ' + s.activeSurveys + ' 批，已形成 ' + s.reportCount + ' 份达标部门报告。'],
        [/活动|报名|签到/, '有 ' + c.openEvents + ' 个活动可报名，累计签到 ' + c.attended + ' 人次。'],
        [/课|学习/, '已发布 ' + l.released + ' 堂课，累计 ' + l.completed + ' 人次完成学习。'],
        [
          /办理|转介/,
          s.careTotal == null
            ? '组别人数不足，已隐藏办理量。'
            : '受理 ' + s.careTotal + ' 份，已办结 ' + s.careClosed + ' 份。',
        ],
      ]
        .filter(([re]) => re.test(q))
        .map(([, v]) => v)
        .join('')
      return {
        tool,
        data,
        summary,
        gap: /(本月|季度|去年|今年|排名|趋势|环比|上周|本周|部门|部[的有]|昨天|今天|按日|月度|满意度|平均|率)/.test(
          q,
        )
          ? '目前仅能查询全公司累计和当前待办，无法按指定条件计算。季度对比可在问卷与报告中查阅。'
          : '',
      }
    }
    if (tool === 'course') {
      const doc = await generate(
        `创作适合${job}的非医疗岗位课。基于具体工作冲突，提供可直接练习的说法，服务于员工本人的情绪支持与岗位协作。客服复听只指员工向班长申请内部复盘。杜绝对外公开或录制真实客户资料。不要虚构手册、审批流程或资源，后续资源只可选择心屿现有的沙盘、倾诉、专业预约或放松练习。选择反馈应解释两种行为的区别。严格按以下英文字段名输出对应中文内容，每项简明、完整，正文约160字，其他每项约50字，不要数组。${JSON.stringify(labels)}`,
        1450,
      )
      return { tool, doc: validate({ ...doc, job }), dept }
    }
    if (tool === 'event') {
      const capacity = Number(q.match(/(\d+)\s*(?:人|位)/)?.[1] || 20)
      const minutes = Number(q.match(/(\d+)\s*分钟/)?.[1] || Number(q.match(/(\d+)\s*小时/)?.[1] || 1) * 60)
      const doc = await generate(
        `起草以放松、支持和恢复为目的的职工关爱活动，必须自愿、低压力，不考核、不竞赛、不训练业务技能。${capacity}人，${minutes}分钟。输出 {"title":"活动标题","description":"含分段分钟数、人数分组、场地、材料、可退出方式和复盘的可执行方案，250字以内"}。不要包含个人信息。`,
        690,
      )
      if (typeof doc.title !== 'string' || typeof doc.description !== 'string')
        fail(502, '未能生成有效活动提案，请重试')
      const description = doc.description.split(/[”']?\s*[{}]/)[0].trim()
      return { tool, doc: { title: doc.title, description, capacity, minutes, dept } }
    }
    if (tool === 'schedule') {
      const doc = await generate(
        '仅起草非敏感站内提醒。返回 {"title":"20字内中性标题","body":"简短提醒正文，不含任何个人情况","time":"按北京时间 YYYY-MM-DDTHH:mm 格式的发送时间"}。当前北京时间 ' +
          new Date(Date.now() + 28800000).toISOString().slice(0, 16),
        360,
      )
      return { tool, doc: { ...doc, time: parseSchedule(q), dept } }
    }
    fail(422, '可以查询组织汇总、制作课程、起草活动或安排推送。请补充具体任务。')
  })
  post('/studio/event', union, ({ user, body }) => tx(() => modules.community.draft(user, body)))
  return {
    stats,
    recent,
    tick,
    seed() {
      examples.forEach((doc, i) => {
        const id = randomUUID()
        run(
          "INSERT INTO courses(id,author,doc,dept,state,rev,at,reviewer,note) VALUES(?,?,?,?,'已发布',1,?,'u02','虚构演示，未作专业背书')",
          id,
          'u01',
          JSON.stringify(doc),
          '全公司',
          Date.now() - i * 86400000,
        )
        if (!i)
          for (let n = 1; n <= 8; n++)
            run(
              'INSERT INTO progress VALUES(?,?,?,?,?,?)',
              id,
              'e0' + n,
              n === 1 ? 1 : 3,
              n === 1 ? null : 'good',
              n === 1 ? null : +(n < 8),
              Date.now(),
            )
      })
    },
  }
}
