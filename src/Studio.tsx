import { online } from './cloud'
import { useState, useEffect, useRef } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Download,
  Plus,
  Send,
  Sparkles,
  Users,
  ArrowLeft,
  RotateCcw,
} from 'lucide-react'
import { api, type PageProps, localTime, saveFile } from './shared'
import { ObjectArt } from './Home'
import './studio.css'
type Actions = PageProps & {
  run: (fn: () => Promise<void>) => void
  busy: boolean
  reload: () => Promise<void>
  data: any
}
function Fields({
  doc,
  labels,
  edit,
  p,
}: {
  doc: any
  labels: Record<string, string>
  edit: (doc: any) => void
  p: Actions
}) {
  return (
    <>
      {Object.entries(labels).map(([k, label]) => {
        const options =
          k === 'job'
            ? p.data.jobs
            : k === 'dept'
              ? ['全公司', ...p.data.departments]
              : k === 'channel'
                ? p.data.channels
                : null
        const props = {
          value: doc[k] ?? '',
          onChange: (e: any) =>
            edit({
              ...doc,
              [k]: ['capacity', 'minutes'].includes(k) ? Number(e.target.value) : e.target.value,
            }),
        }
        return (
          <label key={k}>
            {label}
            {options ? (
              <select {...props}>
                {options.map((t: string) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            ) : ['capacity', 'minutes', 'time', 'title'].includes(k) ? (
              <input type={k === 'time' ? 'datetime-local' : k === 'title' ? 'text' : 'number'} {...props} />
            ) : (
              <textarea rows={['body', 'description'].includes(k) ? 5 : 2} {...props} />
            )}
          </label>
        )
      })}
    </>
  )
}
function Report({ info, go }: { info: any; go: (s: string) => void }) {
  const { survey: s, community: c, courses: l } = info
  const groups = [
    [
      '问卷与改善',
      'survey',
      ClipboardList,
      [
        ['收集中', s.activeSurveys],
        ['达标部门报告', s.reportCount],
        ['待复盘', s.openActions],
      ],
    ],
    [
      '匿名心愿',
      'community',
      Users,
      [
        ['公开心愿', c.wishes],
        ['待回应', c.unanswered],
        ['待处理举报', c.reports],
      ],
    ],
    [
      '活动进度',
      'events',
      CalendarDays,
      [
        ['投票中', c.polls],
        ['草稿及待审', c.drafts],
        ['报名中', c.openEvents],
        ['报名人次', c.registrations],
        ['候补', c.waitlisted],
        ['签到', c.attended],
        ['反馈', c.feedback],
      ],
    ],
    [
      '心灵课堂',
      'studio',
      BookOpen,
      [
        ['已发布', l.released],
        ['待审核', l.review],
        ['参与学习人次', l.learners],
        ['完成人次', l.completed],
      ],
    ],
  ] as const
  return (
    <div className="stack">
      <div className="stats-grid">
        {groups.map(([title, r, Icon, metrics]) => (
          <button className="panel stats-block" key={r} onClick={() => go(r)}>
            <div className="spread">
              <h3>
                <Icon size={19} />
                {title}
              </h3>
              <ChevronRight size={16} />
            </div>
            <div className="stats-row">
              {metrics.map(([t, v]) => (
                <span key={t}>
                  <b>{v}</b>
                  <small>{t}</small>
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
      {s.changes?.length > 0 && (
        <section className="panel stack">
          <div className="spread">
            <h3>同口径需求变化</h3>
            <button className="quiet-link" onClick={() => go('survey')}>
              查阅部门报告
              <ChevronRight size={14} />
            </button>
          </div>
          {s.changes.map((c: any, i: number) => (
            <button className="change-line" key={i} onClick={() => go('survey')}>
              <span>
                {c.dept}
                <small>{c.title}</small>
              </span>
              <span className="change-bars">
                <i style={{ width: (c.baseline / 3) * 100 + '%' }} />
                <i style={{ width: (c.avg / 3) * 100 + '%' }} />
              </span>
              <span>
                <small>
                  {c.prior}　{c.baseline.toFixed(1)}
                </small>
                {c.period}　{c.avg.toFixed(1)}
              </span>
            </button>
          ))}
          <small>每项满分 3 分。仅对照同部门、相同题项和计分方法的两份最近达标报告，分值反映资源需求。</small>
        </section>
      )}
      <section className="panel stack">
        <h3>关爱服务办理量</h3>
        <p>
          {s.careTotal == null
            ? '人数较少，已隐藏分组数据。'
            : '累计受理 ' + s.careTotal + ' 份，已办结 ' + s.careClosed + ' 份。'}
        </p>
        <small>
          截至 {new Date(info.asOf).toLocaleString('zh-CN')}
          。来源为全公司业务库。待办取当前状态，参与按活动或课程累计去重人次，报名含签到。部门汇总仅计截止后达到{' '}
          {s.threshold} 人门槛的报告。
        </small>
      </section>
    </div>
  )
}
const initial = { title: '', body: '', dept: '全公司', time: '', channel: '站内消息' }
function Push({ p, start }: { p: Actions; start?: any }) {
  const [doc, edit] = useState({ ...initial, ...start }),
    [preview, show] = useState(false),
    [done, set] = useState(false)
  const at = Date.parse(doc.time + ':00+08:00')
  if (done)
    return (
      <p role="status">
        已保存到关爱日历。
        <button
          className="btn"
          onClick={() => {
            edit(initial)
            set(false)
            show(false)
            p.go('calendar')
          }}
        >
          查看计划
        </button>
      </p>
    )
  return (
    <div className="stack">
      <h3>推送安排</h3>
      <Fields
        p={p}
        doc={doc}
        labels={{
          title: '标题',
          body: '正文',
          dept: '接收范围',
          time: '发送时间（北京时间）',
          channel: '渠道',
        }}
        edit={(d) => {
          edit(d)
          show(false)
        }}
      />
      <small>
        仅限通用活动信息。报告和申请使用系统中性提醒。隔离邮件和故障演练仅模拟外部渠道，站内消息会实际送达。
      </small>
      {!preview ? (
        <button className="btn primary" disabled={!doc.title || !doc.body || !at} onClick={() => show(true)}>
          预览推送
        </button>
      ) : (
        <div className="review-box stack">
          <h3>{doc.title}</h3>
          <p>{doc.body}</p>
          <small>
            {doc.dept} · {doc.channel} · {doc.time.replace('T', ' ')} 北京时间
          </small>
          <button
            className="btn primary"
            disabled={p.busy}
            onClick={() =>
              p.run(async () => {
                await api('/calendar/create', { ...doc, at })
                set(true)
                await p.reload()
              })
            }
          >
            确认排程
          </button>
        </div>
      )}
    </div>
  )
}
function Calendar(p: Actions) {
  const [form, show] = useState(false)
  const modify = (id: string, path: string) =>
    p.run(async () => {
      await api('/calendar/' + id + '/' + path, {})
      await p.reload()
    })
  return (
    <div className="stack">
      <div className="spread">
        <h1>关爱日历</h1>
        <button className="btn primary" onClick={() => show(!form)}>
          {form ? (
            '收起'
          ) : (
            <>
              <Plus size={16} />
              新建推送
            </>
          )}
        </button>
      </div>
      {form && (
        <section className="panel">
          <Push p={p} />
        </section>
      )}
      <div className="studio-grid">
        <section className="panel stack">
          <h2>推送与回执</h2>
          {!p.data.plans.length && <p>暂无推送计划。新建推送后，可在这里检查接收人数和失败原因。</p>}
          {p.data.plans.map((t: any) => (
            <div className="stack plan" key={t.id}>
              <div className="spread">
                <b>{t.title}</b>
                <small>{t.state}</small>
              </div>
              <p>{t.body}</p>
              <small>
                {localTime(t.at)} · {t.dept} · {t.channel} · 已投递 {t.sent}/{t.total} · 失败 {t.failed} ·
                最多尝试 {t.tries || 0} 次
              </small>
              {t.reason && <small>{t.reason}</small>}
              {t.state === '已排程' && (
                <button className="btn" onClick={() => modify(t.id, 'cancel')}>
                  取消计划
                </button>
              )}
              {!!t.failed && (
                <button className="btn" onClick={() => modify(t.id, 'retry')}>
                  重试失败项
                </button>
              )}
            </div>
          ))}
        </section>
        <section className="panel stack">
          <h2>近期活动</h2>
          {p.data.calendar.map((e: any) => (
            <button key={e.id} className="course-row" onClick={() => p.go('events')}>
              <b>{e.title}</b>
              <small>
                {localTime(e.starts)} · {e.place} · {e.minutes} 分钟
              </small>
            </button>
          ))}
          {!p.data.calendar.length && <p>已发布的活动将在这里显示。</p>}
          <button className="btn" onClick={() => p.go('events')}>
            管理活动
          </button>
        </section>
      </div>
    </div>
  )
}
function Course({ p, value, back }: { p: Actions; value: any; back: () => void }) {
  const { data, run, user, toast, busy, reload } = p
  const editable = !value.id || (value.author === user.id && ['草稿', '退回'].includes(value.state))
  const [item, set] = useState(value),
    [view, show] = useState(!editable),
    [note, noteEdit] = useState('')
  const { doc, dept } = item
  function action(next: string) {
    run(async () => {
      await api('/studio/' + item.id + '/action', { next, rev: item.rev, note })
      toast('课程状态已更新')
      back()
      await reload()
    })
  }
  function save(copy = false) {
    run(async () => {
      await api('/studio/save', copy ? { doc, dept } : item)
      toast('草稿已保存，打开后可以送审')
      back()
      await reload()
    })
  }
  return (
    <div className="panel stack course-editor">
      <div className="spread">
        <button className="quiet-link" onClick={back}>
          <ArrowLeft size={16} />
          返回列表
        </button>
        <div className="row">
          {editable && (
            <button className="btn" onClick={() => show(!view)}>
              {view ? '编辑' : '预览'}
            </button>
          )}
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const r = await api('/studio/export', { doc })
                saveFile(r.data, doc.title + '.pptx')
              })
            }
          >
            <Download size={16} />
            可编辑 PPTX
          </button>
        </div>
      </div>
      {view ? (
        <>
          <div className="poster">
            <div>
              <small>
                {dept} · {doc.job} · {item.state || '未保存'}
              </small>
              <h2>{doc.title}</h2>
              <p>{doc.poster}</p>
            </div>
            <ObjectArt index={3} />
          </div>
          {Object.entries(data.labels)
            .slice(2)
            .map(([k, t]: any) => (
              <div key={k}>
                <h3>{t}</h3>
                <p>{doc[k]}</p>
              </div>
            ))}
        </>
      ) : (
        <Fields
          p={p}
          doc={{ ...doc, dept }}
          labels={{ dept: '接收范围', ...data.labels }}
          edit={({ dept, ...d }) => set({ ...item, dept, doc: d })}
        />
      )}
      {item.note && <p>审核意见　{item.note}</p>}
      {editable && (
        <button className="btn primary" disabled={busy} onClick={() => save()}>
          保存草稿
        </button>
      )}
      {value.state === '草稿' && editable && (
        <button className="btn" disabled={busy || item !== value} onClick={() => action('待审核')}>
          提交已保存版本审核
        </button>
      )}
      {value.state === '待审核' &&
        (data.reviewer && user.id !== value.author ? (
          <>
            <label>
              审核意见
              <textarea
                value={note}
                onChange={(e) => noteEdit(e.target.value)}
                placeholder="核实岗位事实、授权边界、内容风险与练习安全性"
              />
            </label>
            <div className="row">
              <button
                className="btn primary"
                disabled={busy || !note.trim()}
                onClick={() => action('已审核')}
              >
                审核通过
              </button>
              <button className="btn danger" disabled={busy || !note.trim()} onClick={() => action('退回')}>
                退回修改
              </button>
            </div>
          </>
        ) : (
          <p>等待独立复核。{data.demo ? '演示复核账号为 u02。' : ''}</p>
        ))}
      {value.state === '已审核' && (
        <button className="btn primary" disabled={busy} onClick={() => action('已发布')}>
          确认发布至{dept}
        </button>
      )}
      {!editable && (
        <button className="btn" onClick={() => save(true)}>
          复用为新草稿
        </button>
      )}
    </div>
  )
}
function Assistant(p: Actions) {
  const { data, go, run, busy, route } = p
  const [q, query] = useState(''),
    [answer, set] = useState<any>(null),
    [find, search] = useState(''),
    [filter, select] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const overview = route === 'overview',
    doc = answer?.doc
  function ask() {
    const ctl = new AbortController()
    abort.current = ctl
    run(async () => {
      set(null)
      const result = await api('/studio/ask', { prompt: q }, ctl.signal)
      set(result)
      abort.current = null
    })
  }
  if (answer?.tool === 'course') return <Course p={p} value={answer} back={() => set(null)} />
  const list = data.items.filter(
    (r: any) => (!filter || r.state === filter) && (r.doc.title + r.doc.job + r.dept).includes(find.trim()),
  )
  const sv = data.survey,
    cm = data.community
  return (
    <div className="stack">
      <div className="spread">
        <h1>{overview ? '工会工作台' : '内容工坊'}</h1>
        {!overview && (
          <button
            className="btn primary"
            onClick={() => set({ tool: 'course', dept: '全公司', doc: { job: data.jobs[0] } })}
          >
            <Plus size={16} />
            新建课程
          </button>
        )}
      </div>
      <div className={overview ? 'studio-grid' : 'stack'}>
        <section className="panel assistant stack">
          <h2>
            <Sparkles size={21} /> 工会 AI 助手
          </h2>
          <div className="prompt-bar">
            <textarea
              rows={2}
              aria-label="工会任务"
              value={q}
              onChange={(e) => query(e.target.value)}
              placeholder="查询汇总，或描述岗位、人数和时长，我来起草…"
            />
            <button
              className="btn primary"
              disabled={!busy && !q.trim()}
              onClick={() => (busy ? abort.current?.abort() : ask())}
            >
              {busy ? (
                '停止生成'
              ) : (
                <>
                  <Send size={15} />
                  发送
                </>
              )}
            </button>
          </div>
          <div className="row">
            {[
              '有多少条心愿待回应？',
              '为装维准备 18 人 35 分钟的团辅活动',
              '为客服生成一堂投诉复盘微课',
              '周五下午三点推送散步活动提醒',
            ].map((t) => (
              <button key={t} className="suggest" onClick={() => query(t)}>
                {t}
              </button>
            ))}
          </div>
          <small>
            {busy
              ? online
                ? '云端模型正在处理，可随时停止。'
                : '本机模型正在处理，可随时停止。'
              : online
                ? 'Cloudflare Workers AI · 仅可使用虚构任务，草稿需人工核实。'
                : '仅使用组织汇总。请勿输入私人材料。所有草稿均需人工核实。'}
          </small>
        </section>
        {overview && (
          <aside className="panel stack todo">
            <h2>待我跟进</h2>
            {[
              ['community', '心愿待回应', cm.unanswered],
              ['community', '举报待处理', cm.reports],
              ['survey', '改善待复盘', sv.openActions],
              ['studio', '课程待审核', data.courses.review],
            ].map(([r, t, n]) => (
              <button key={t} onClick={() => go(r)} className="spread">
                <span>{t}</span>
                <b>
                  {n} <ChevronRight size={14} />
                </b>
              </button>
            ))}
          </aside>
        )}
      </div>
      {answer?.tool === 'stats' && (
        <div className="panel stack">
          <h2>组织汇总查询</h2>
          <p>{answer.gap || answer.summary}</p>
          <Report info={answer.data} go={go} />
          <button className="btn" onClick={() => set(null)}>
            收起结果
          </button>
        </div>
      )}
      {answer?.tool === 'schedule' && (
        <section className="panel">
          <Push p={p} start={doc} />
        </section>
      )}
      {answer?.tool === 'event' && (
        <div className="panel stack">
          <h2>活动提案</h2>
          <Fields
            p={p}
            labels={{
              title: '标题',
              description: '活动内容',
              capacity: '人数',
              minutes: '分钟',
              dept: '范围',
            }}
            doc={doc}
            edit={(d) => set({ ...answer, doc: d })}
          />
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api('/studio/event', doc)
                p.toast('已转为活动草稿，请核对时间和场地')
                go('events')
              })
            }
          >
            存为活动草稿
          </button>
        </div>
      )}
      {overview ? (
        !answer && <Report info={data} go={go} />
      ) : (
        <section className="panel stack">
          <div className="spread">
            <h2>课程库</h2>
            <div className="row">
              <input
                placeholder="检索岗位、标题或部门"
                value={find}
                onChange={(e) => search(e.target.value)}
              />
              <select aria-label="课程状态" value={filter} onChange={(e) => select(e.target.value)}>
                <option value="">全部状态</option>
                {['草稿', '待审核', '退回', '已审核', '已发布'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          {list.map((r: any) => (
            <button key={r.id} className="course-row" onClick={() => set({ ...r, tool: 'course' })}>
              <div className="spread">
                <h3>{r.doc.title}</h3>
                <b>
                  {r.state} <ChevronRight size={15} />
                </b>
              </div>
              <small>
                {r.doc.job} · {r.dept} · 参与 {r.learners} 人 · 完成 {r.completed} 人 ·{' '}
                {r.useful == null ? '反馈不足 5 份' : r.useful + '% 认为有帮助'}
              </small>
            </button>
          ))}
          {!list.length && <p>没有匹配课程。可从新建或 AI 草稿开始。</p>}
        </section>
      )}
    </div>
  )
}
function Learn(p: Actions) {
  const [id, set] = useState(''),
    [q, query] = useState('')
  const items = p.data.items,
    course = items.find((r: any) => r.id === id),
    doc = course?.doc
  function progress(step: number, fields: any = {}) {
    p.run(async () => {
      await api('/learn/' + id, { step, ...fields })
      await p.reload()
      if (step === 3) p.toast('已完成课程并收到反馈')
    })
  }
  const results = items.filter((r: any) => JSON.stringify(r.doc).includes(q.trim()))
  if (!doc)
    return (
      <div className="stack">
        <div className="spread">
          <h1>心灵课堂</h1>
          <input
            type="search"
            placeholder="搜索案例、岗位或标题"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
        </div>
        <div className="learn-grid">
          {results.map((r: any, i: number) => (
            <button key={r.id} className="panel learn-card stack" onClick={() => set(r.id)}>
              <div className="spread">
                <small>{r.doc.job} · 约 5 分钟</small>
                <ObjectArt index={i % 4} />
              </div>
              <h2>{r.doc.title}</h2>
              <p>{r.doc.scene}</p>
              <b>
                {r.step === 3 ? '回看课程' : r.step ? '继续学习' : '开始学习'} <ArrowRight size={17} />
              </b>
            </button>
          ))}
        </div>
        {!results.length && <p>暂无匹配的课程，试试其他关键词或稍后再来。</p>}
      </div>
    )
  const choices = course.id.charCodeAt(0) % 2 ? ['good', 'bad'] : ['bad', 'good']
  return (
    <article className="panel stack lesson">
      <button className="quiet-link" onClick={() => set('')}>
        <ArrowLeft size={16} />
        返回课堂
      </button>
      <small>
        {doc.job} · {course.step === 3 ? '已完成' : '学习中'}
      </small>
      <h1>{doc.title}</h1>
      <p className="review-box">{doc.scene}</p>
      <p>{doc.body}</p>
      {!course.step ? (
        <button className="btn primary" disabled={p.busy} onClick={() => progress(1)}>
          试试情境选择
        </button>
      ) : (
        <>
          <h2>{doc.question}</h2>
          {choices.map((key) => (
            <button
              className="answer"
              key={key}
              aria-pressed={course.answer === key}
              disabled={p.busy || course.step === 3}
              onClick={() => progress(2, { answer: key })}
            >
              {course.answer === key && '你的选择 · '}
              {doc[key]}
            </button>
          ))}
        </>
      )}
      {course.step >= 2 && (
        <>
          <p className="review-box">
            {course.answer === 'good' ? '你的选择能照顾到当前情境。' : '再看看另一种做法。'}
            {doc.feedback}
          </p>
          <h2>现在练一练</h2>
          <p>{doc.exercise}</p>
          <p>{doc.tip}</p>
          <h3>接下来</h3>
          <p>{doc.resource}</p>
          {course.step === 3 ? (
            <p>已完成 · 你的反馈为{course.helpful ? '有帮助' : '还需改进'}</p>
          ) : (
            <div className="row">
              完成练习后，这堂课对你有帮助吗？
              <button className="btn primary" disabled={p.busy} onClick={() => progress(3, { helpful: 1 })}>
                有帮助
              </button>
              <button className="btn" disabled={p.busy} onClick={() => progress(3, { helpful: 0 })}>
                还需改进
              </button>
            </div>
          )}
          <button className="btn" onClick={() => p.go('relax')}>
            放松一下
          </button>
        </>
      )}
    </article>
  )
}
export default function Studio(p: PageProps) {
  const [data, set] = useState<any>(),
    [error, message] = useState(''),
    [busy, status] = useState(false)
  const { route } = p
  async function reload() {
    if (route === 'learn') set(await api('/learn'))
    else {
      const [a, b, c] = await Promise.all([api('/overview'), api('/studio'), api('/calendar')])
      set({ ...a, ...b, ...c })
    }
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    message('')
    status(true)
    try {
      await fn()
    } catch (e: any) {
      message(e.name === 'AbortError' ? '生成已停止' : e.message)
      window.scrollTo(0, 0)
    } finally {
      status(false)
    }
  }
  useEffect(() => {
    run(reload)
    if (route === 'calendar') {
      const n = setInterval(() => reload().catch((e) => message(e.message)), 15000)
      return () => clearInterval(n)
    }
  }, [])
  const args = { ...p, data, run, reload, busy }
  return (
    <div className="stack studio">
      {error && (
        <div role="alert" className="spread review-box">
          {error}
          <button className="btn" onClick={() => run(reload)}>
            <RotateCcw size={15} />
            刷新
          </button>
        </div>
      )}
      {data ? (
        route === 'learn' ? (
          <Learn {...args} />
        ) : route === 'calendar' ? (
          <Calendar {...args} />
        ) : (
          <Assistant {...args} />
        )
      ) : (
        busy && '正在读取…'
      )}
    </div>
  )
}
