import { useEffect, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  LockKeyhole,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { api, type PageProps } from './shared'
import Care from './survey-care'
import './survey.css'

import { Back, Empty, inputTime, instant, time } from './survey-ui'
type Form = {
  id: string
  title: string
  purpose: string
  tip: string
  group: string
  questions: string[]
  source: string
  license: string
  version: string
  category: string
  scoring: string
  audience: string
  status: string
  url?: string
  locked?: boolean
  rev?: number
}
type Brief = {
  id: string
  title: string
  batch?: string
  template: string
  updated: number
  submitted?: number
}
type Entry = {
  id?: string
  data: Form
  answers: (number | null)[]
  batch?: string
  rev?: number
  submitted?: number
  score?: number
  support?: { reference: string; minTotal: number }
}
type Invite = { id: string; data: Form; period: string; ends: number }
type Action = {
  id: string
  title: string
  owner: string
  name: string
  metric: string
  due: number
  review?: string
  completed?: number
}
type Batch = {
  id: string
  title: string
  dept: string
  state: string
  period: string
  n?: number
  avg?: number
  starts: number
  ends: number
  version: string
  actions?: Action[]
}
type Report = {
  id: string
  data: Form
  period: string
  dept: string
  n: number
  avg: number
  starts: number
  ends: number
  threshold: number
  means: number[]
  trend: { period: string; avg: number }[]
  owners: { id: string; name: string }[]
  actions: Action[]
}
type List = {
  library: Form[]
  pending: Form[]
  drafts: Form[]
  departments: string[]
  invitations: Invite[]
  mine: Brief[]
  batches: Batch[]
  threshold: number
  rating: string[]
}
type Detail =
  | { type: 'entry'; entry: Entry }
  | { type: 'draft'; form?: Form }
  | { type: 'preview'; form: Form }
  | { type: 'report'; report: Report }
type Work = (callback: () => Promise<void>) => Promise<void>
type Common = {
  busy: boolean
  run: Work
  back: () => void
  refresh: () => Promise<void>
  show: (p: Detail) => void
  data: List
} & PageProps

function Artwork() {
  return (
    <svg className="sv-art" width="208" height="160" viewBox="0 0 208 160" aria-hidden>
      <defs>
        <linearGradient id="sv-note" x1="0" x2=".8" y1="0" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#faf3df" />
        </linearGradient>
        <linearGradient id="sv-seal" x1="0" x2="1" y1="0" y2=".5">
          <stop stopColor="#ffe3a5" />
          <stop offset=".5" stopColor="#efaf5e" />
          <stop offset="1" stopColor="#ce7e32" />
        </linearGradient>
        <filter id="sv-shade" x="-35%" width="170%" height="180%">
          <feDropShadow dx="2" dy="8" stdDeviation="7" floodColor="#3c6458" floodOpacity=".21" />
        </filter>
      </defs>
      <g filter="url(#sv-shade)" transform="rotate(-11 100 80)">
        <rect x="38" y="27" width="107" height="113" rx="13" fill="#669b89" />
        <rect x="36" y="22" width="107" height="113" rx="13" fill="#8cbba8" />
      </g>
      <g filter="url(#sv-shade)" transform="rotate(9 104 82)">
        <rect x="58" y="21" width="107" height="118" rx="12" fill="#e6d5b2" />
        <rect x="58" y="17" width="107" height="118" rx="12" fill="url(#sv-note)" />
        {[0, 1, 2].map((i) => (
          <g
            key={i}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="3"
            transform={`translate(75 ${49 + 25 * i})`}
          >
            {i < 2 ? <path stroke="#458673" d="M0 0l4 4L12 -5" /> : <circle r="5" cx="6" stroke="#d3d7c9" />}
            <path stroke="#c5d4c8" d="M23 0h43" />
          </g>
        ))}
      </g>
      <g filter="url(#sv-shade)">
        <circle cx="152" cy="115" r="20" fill="url(#sv-seal)" />
        <path
          d="M141 116l7 6 14-15"
          stroke="#fff6e7"
          strokeWidth="4"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}
function Info({ form: f }: { form: Form }) {
  return (
    <details className="sv-info">
      <summary>来源、许可与计分</summary>
      <dl>
        {[
          ['适用对象', f.audience],
          ['版本', f.version],
          ['来源', f.source],
          ['许可', f.license],
          ['计分', f.scoring],
          ['状态', f.status],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {f.url && (
        <a href={f.url} rel="noopener noreferrer" target="_blank">
          查看原始资料
        </a>
      )}
    </details>
  )
}
function own(data: Form, batch?: string): Entry {
  return { data, batch, answers: data.questions.map(() => null) }
}
function Answer({ item, ...p }: Common & { item: Entry }) {
  const [entry, setEntry] = useState(item)
  const [review, setReview] = useState(false)
  const [deleting, del] = useState(false)
  const { answers, data: f } = entry
  const closed =
    !!entry.batch &&
    !entry.submitted &&
    !p.data.invitations.some((b) => b.id === entry.batch && b.ends > Date.now())
  const count = answers.filter((n) => n !== null).length
  const ranked = answers.map((v, i) => ({ v: v ?? 0, i })).sort((a, b) => b.v - a.v)
  const top = ranked.filter((r) => r.v === ranked[0].v && r.v > 0)
  const saved = (submit: boolean) =>
    p.run(async () => {
      const value = await api<Entry>('/survey/entry', {
        id: entry.id,
        template: f.id,
        batch: entry.batch,
        rev: entry.rev,
        answers,
        submit,
        confirm: submit,
      })
      setEntry(value)
      setReview(false)
      if (submit) window.scrollTo({ top: 0, behavior: 'instant' })
      p.toast(submit ? '个人报告已生成' : '进度已保存，稍后可以继续')
      await p.refresh()
    })
  return (
    <div className="sv-narrow sv-appear">
      <Back back={p.back} label="返回测评" />
      <div className="sv-title">
        <h1>{f.title}</h1>
        <span className="sv-tag">
          <LockKeyhole size={13} />
          {entry.submitted ? '个人报告' : entry.batch ? '工会邀请' : '私人自测'}
        </span>
      </div>
      {entry.submitted ? (
        <div className="sv-hero">
          <p className="sv-lead">支持需求合计</p>
          <div className="sv-score">
            {entry.score}
            <small> / {answers.length * 3} 分</small>
          </div>
          <p>
            {top.length
              ? '你更希望得到的支持是「' + top.map((t) => f.questions[t.i]).join('」「') + '」。'
              : '这次你没有选择额外的支持需求。想找人聊聊时，关爱服务随时可以打开。'}
          </p>
          <small>
            {time(entry.submitted)} 提交 · {f.version}
          </small>
        </div>
      ) : (
        <>
          <p>{f.purpose}</p>
          <div className="sv-note">
            <ShieldCheck size={20} />
            <span>
              自愿参加。
              {entry.batch
                ? `个人答案和报告仅你可见。截止后，满 ${p.data.threshold} 人才向本部门正职和公司工会提供部门汇总。提交后无法改答。`
                : '只有你能查看答卷和报告，不参加部门统计。可随时删除。'}
            </span>
          </div>
          <div className="sv-progress">
            <progress max={answers.length} value={count} />
            <span>
              {count} / {answers.length}
            </span>
          </div>
        </>
      )}
      {entry.support && (
        <div className="panel sv-stack">
          <h2>愿意让专员优先联系你吗？</h2>
          <p>
            这份答卷达到了自愿关爱邀请条件（合计至少 {entry.support.minTotal} 分，审核记录{' '}
            {entry.support.reference}）。这只是一项支持邀请。当前没有通知任何人。
          </p>
          <p>可以在授权页选择「希望优先联系并安排专业转介」，再指定专员、联系方式和访问期限。也可以跳过。</p>
          <div className="sv-row">
            <button className="btn primary" onClick={() => p.go('care')}>
              查看授权选项
            </button>
            <button className="btn" onClick={() => setEntry({ ...entry, support: undefined })}>
              暂时不用
            </button>
          </div>
        </div>
      )}
      {closed && <p className="sv-note">这次邀请已截止。未提交的草稿不会纳入部门汇总，可以自行删除。</p>}
      <div className="panel sv-stack">
        {entry.submitted || review || closed ? (
          <>
            <h2>{review ? '核对答案' : '我的选择'}</h2>
            {answers.map((val, i) => (
              <div key={i} className="sv-answer">
                <span>{f.questions[i]}</span>
                <strong>{val === null ? '未作答' : p.data.rating[val] + ' · ' + val + ' 分'}</strong>
              </div>
            ))}
            <small>{f.scoring}</small>
          </>
        ) : (
          <>
            <h2>最近两周，你有多需要这些支持？</h2>
            {f.questions.map((q, i) => (
              <fieldset key={i} className="sv-question">
                <legend>
                  {i + 1}. {q}
                </legend>
                <div>
                  {p.data.rating.map((label, j) => (
                    <label key={label}>
                      <input
                        type="radio"
                        name={'q' + i}
                        checked={answers[i] === j}
                        onChange={() =>
                          setEntry({ ...entry, answers: answers.map((a, k) => (k === i ? j : a)) })
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </>
        )}
        <Info form={f} />
      </div>
      {entry.submitted ? (
        <div className="sv-stack">
          <h2>留一个可选的下一步</h2>
          <p>{f.tip}。如果希望有人陪你整理，可以主动联系关爱专员。报告不会随申请发送。</p>
          <div className="sv-row">
            <button className="btn primary" onClick={() => p.go('care')}>
              找关爱专员
            </button>
            <button className="btn" onClick={() => p.go('relax')}>
              放松片刻
            </button>
            <button className="btn" onClick={() => p.go('chat')}>
              聊一聊
            </button>
          </div>
        </div>
      ) : (
        !closed && (
          <div className="sv-row">
            <button
              disabled={p.busy}
              className="btn"
              onClick={() => (review ? setReview(false) : saved(false))}
            >
              {review ? '返回改答' : '保存进度'}
            </button>
            <button
              disabled={p.busy || count !== answers.length}
              className="btn primary"
              onClick={() => (review ? saved(true) : setReview(true))}
            >
              {review ? '确认提交' : '核对答案'} <ArrowRight size={17} />
            </button>
          </div>
        )
      )}
      {entry.id && (!entry.submitted || !entry.batch) && (
        <div className="sv-row">
          {deleting ? (
            <>
              <span>将删除这份答卷和相关进度。</span>
              <button
                className="btn danger"
                disabled={p.busy}
                onClick={() =>
                  p.run(async () => {
                    await api('/survey/remove/' + entry.id, {})
                    p.back()
                    await p.refresh()
                    p.toast('已删除')
                  })
                }
              >
                确认删除
              </button>
              <button className="btn" onClick={() => del(false)}>
                取消
              </button>
            </>
          ) : (
            <button className="sv-link sv-danger" onClick={() => del(true)}>
              <Trash2 size={15} />
              删除这份答卷
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Editor({ form, ...p }: Common & { form?: Form }) {
  const [d, set] = useState({
    title: form?.title || '',
    questions: form?.questions || ['', ''],
    purpose: form?.purpose || '',
    tip: form?.tip || '',
    group: form?.group || '',
  })
  return (
    <div className="sv-narrow sv-appear">
      <Back back={p.back} label="返回问卷中心" />
      <h1>{form?.rev ? '编辑草稿' : form ? '复用问卷' : '新建岗位调研'}</h1>
      <p>只询问具体的支持需求。请勿收集身份或健康资料、复制标准量表或给出临床判断。</p>
      <form
        className="panel sv-stack"
        onSubmit={(e) => {
          e.preventDefault()
          p.run(async () => {
            const saved = await api<Form>('/survey/drafts', {
              ...d,
              id: form?.rev ? form.id : undefined,
              rev: form?.rev,
              sourceTemplate: form && !form.rev ? form.id : undefined,
            })
            await p.refresh()
            p.show({ type: 'preview', form: saved })
            p.toast('草稿已保存')
          })
        }}
      >
        <label>
          标题
          <input
            required
            maxLength={40}
            value={d.title}
            onChange={(e) => set({ ...d, title: e.target.value })}
          />
        </label>
        <label>
          用途
          <textarea
            required
            maxLength={160}
            value={d.purpose}
            onChange={(e) => set({ ...d, purpose: e.target.value })}
          />
        </label>
        <h3>最近两周，你有多需要这些支持？</h3>
        {d.questions.map((q, i) => (
          <div className="sv-input-row" key={i}>
            <input
              aria-label={`第 ${i + 1} 项支持`}
              required
              maxLength={80}
              placeholder="例如，复杂工单后有时间整理记录"
              value={q}
              onChange={(e) =>
                set({ ...d, questions: d.questions.map((v, j) => (j === i ? e.target.value : v)) })
              }
            />
            <button
              type="button"
              disabled={d.questions.length <= 2}
              className="btn"
              aria-label="移除这项"
              onClick={() => set({ ...d, questions: d.questions.filter((_, j) => j !== i) })}
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="sv-link"
          disabled={d.questions.length >= 10}
          onClick={() => set({ ...d, questions: [...d.questions, ''] })}
        >
          <Plus size={18} />
          添加支持项
        </button>
        <small>{p.data.rating.join(' / ')}。各项按 0 至 3 分相加。</small>
        <label>
          个人报告建议
          <input
            required
            maxLength={140}
            value={d.tip}
            onChange={(e) => set({ ...d, tip: e.target.value })}
          />
        </label>
        <label>
          团辅建议
          <input
            required
            maxLength={140}
            value={d.group}
            onChange={(e) => set({ ...d, group: e.target.value })}
          />
        </label>
        <button className="btn primary" disabled={p.busy}>
          保存并预览
        </button>
      </form>
    </div>
  )
}
function Preview({ form: f, ...p }: Common & { form: Form }) {
  const [depts, choose] = useState<string[]>([])
  const [date, when] = useState(inputTime(Date.now() + 7 * 86400000))
  const [periods, set] = useState(1)
  const [confirm, ask] = useState(false)
  return (
    <div className="sv-narrow sv-appear">
      <Back back={p.back} label="返回问卷中心" />
      <h1>{f.title}</h1>
      <p>{f.purpose}</p>
      <Info form={f} />
      <div className="panel sv-stack">
        <h2>最近两周，你有多需要这些支持？</h2>
        {f.questions.map((q, i) => (
          <p key={i}>
            {i + 1}. {q}
          </p>
        ))}
        <small>
          选项为{p.data.rating.join('、')}。{f.scoring}
        </small>
        <p>个人建议 · {f.tip}</p>
        <p>团辅建议 · {f.group}</p>
        <button className="sv-link" disabled={p.busy} onClick={() => p.show({ type: 'draft', form: f })}>
          {f.rev ? '编辑草稿' : '复用为新草稿'}
          <ChevronRight size={16} />
        </button>
      </div>
      <form
        className="panel sv-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!confirm) {
            ask(true)
            return
          }
          p.run(async () => {
            const { ids } = await api('/survey/publish', {
              draft: f.rev ? f.id : undefined,
              rev: f.rev,
              template: f.id,
              depts,
              ends: instant(date),
              periods,
              confirm: true,
            })
            p.toast(`已冻结版本并安排 ${ids.length} 个部门批次`)
            p.back()
            await p.refresh()
          })
        }}
      >
        <h2>定向邀请</h2>
        <div className="sv-row">
          {p.data.departments.map((d) => (
            <label key={d} className="sv-check">
              <input
                type="checkbox"
                disabled={confirm}
                checked={depts.includes(d)}
                onChange={(e) => choose(e.target.checked ? [...depts, d] : depts.filter((x) => x !== d))}
              />
              {d}
            </label>
          ))}
        </div>
        <label>
          首期截止时间（北京时间）
          <input
            type="datetime-local"
            disabled={confirm}
            value={date}
            onChange={(e) => when(e.target.value)}
            required
          />
        </label>
        <label>
          邀请频率
          <select disabled={confirm} value={periods} onChange={(e) => set(+e.target.value)}>
            {[1, 2, 3, 4].map((i) => (
              <option key={i} value={i}>
                {i === 1 ? '仅本次' : '连续 ' + i + ' 个季度'}
              </option>
            ))}
          </select>
        </label>
        <small>
          立即发出首期邀请。续期从下一季度开始，若首期尚未截止则顺延至收卷。每部门每季度相同题项仅可发布一次。
        </small>
        {confirm && (
          <div className="sv-note">
            将向{depts.join('、')}发出自愿邀请，共 {depts.length * periods}{' '}
            个批次。发布后题项和计分冻结。每部门满 {p.data.threshold} 人才输出汇总。
          </div>
        )}
        <div className="sv-row">
          {confirm && (
            <button type="button" className="btn" onClick={() => ask(false)}>
              返回修改
            </button>
          )}
          <button className="btn primary" disabled={p.busy || !depts.length}>
            {confirm ? '确认发布' : '核对发放范围'}
          </button>
        </div>
      </form>
    </div>
  )
}

function exportReport(r: Report) {
  const rows: (string | number)[][] = [
    ['部门', '周期', '问卷', '有效人数', '整体需求均值（0 至 3）', '发布版本'],
    [r.dept, r.period, r.data.title, r.n, r.avg, r.data.version],
    ['需求项目', '均值（以 0.5 为单位取整）'],
    ...r.data.questions.map((v, i) => [v, r.means[i]]),
    ['同口径季度', '均值'],
    ...r.trend.map((p) => [p.period, p.avg]),
    ['团辅建议', r.data.group],
  ]
  const csv = rows
    .map((row) =>
      row
        .map((v) => {
          const s = String(v)
            .replace(/[\r\n\t]/g, ' ')
            .replace(/"/g, '""')
          return '"' + (/^\s*[=+\-@]/.test(s) ? "'" : '') + s + '"'
        })
        .join(','),
    )
    .join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  link.download = r.dept + '-' + r.period + '-部门需求汇总.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
function ReportView({ report: r, ...p }: Common & { report: Report }) {
  const [adding, add] = useState(false)
  const [form, set] = useState({
    title: '',
    metric: '',
    due: inputTime(Date.now() + 14 * 86400000),
    owner: p.user.id,
  })
  const reload = async () => {
    await p.refresh()
    p.show({ type: 'report', report: await api('/survey/report/' + r.id) })
  }
  return (
    <div className="sv-narrow sv-appear">
      <Back back={p.back} label="返回部门报告" />
      <div className="sv-title">
        <h1>
          {r.dept} · {r.period}
        </h1>
        <button className="btn" onClick={() => exportReport(r)}>
          <Download size={16} />
          导出汇总
        </button>
      </div>
      <h2>{r.data.title}</h2>
      <div className="panel sv-stack">
        <p>
          {time(r.starts)} 至 {time(r.ends)}
        </p>
        <small>
          冻结版本 · {r.data.version}　有效答卷 {r.n} 份　门槛 {r.threshold} 人
        </small>
        <div className="sv-bars">
          {r.data.questions.map((v, i) => (
            <div key={i}>
              <div className="sv-answer">
                <span>{v}</span>
                <strong>{r.means[i].toFixed(1)} / 3</strong>
              </div>
              <div className="sv-track">
                <i style={{ width: (r.means[i] * 100) / 3 + '%' }} />
              </div>
            </div>
          ))}
        </div>
        <small>按每人每题 0 至 3 分计算需求均值，显示至最接近的 0.5 分。仅反映对关爱资源的需要。</small>
        <h3>同口径趋势</h3>
        <div className="sv-trend">
          {r.trend.map((t) => (
            <div key={t.period}>
              <strong>{t.avg.toFixed(1)}</strong>
              <div style={{ height: t.avg * 20 + 3 + 'px' }} />
              <small>{t.period}</small>
            </div>
          ))}
        </div>
        <small>仅比较本部门题项和计分规则相同、已达标的最近八期，未达标季度不展示。</small>
        <div className="sv-note">团辅建议 · {r.data.group}。</div>
      </div>
      <div className="sv-title">
        <h2>改善与复盘</h2>
        <button className="btn primary" onClick={() => add(!adding)}>
          {adding ? (
            '收起'
          ) : (
            <>
              <Plus size={16} />
              创建改善事项
            </>
          )}
        </button>
      </div>
      {adding && (
        <form
          className="panel sv-stack"
          onSubmit={(e) => {
            e.preventDefault()
            p.run(async () => {
              await api('/survey/actions', { ...form, batch: r.id, due: instant(form.due) })
              add(false)
              set({ ...form, title: '', metric: '' })
              await reload()
              p.toast('已创建改善事项并提醒负责人')
            })
          }}
        >
          <label>
            事项
            <input
              required
              maxLength={100}
              value={form.title}
              onChange={(e) => set({ ...form, title: e.target.value })}
              placeholder="例如，试行午间轮岗"
            />
          </label>
          <label>
            负责人
            <select value={form.owner} onChange={(e) => set({ ...form, owner: e.target.value })}>
              {r.owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            复盘期限（北京时间）
            <input
              required
              type="datetime-local"
              value={form.due}
              onChange={(e) => set({ ...form, due: e.target.value })}
            />
          </label>
          <label>
            复盘指标
            <input
              required
              maxLength={160}
              value={form.metric}
              onChange={(e) => set({ ...form, metric: e.target.value })}
              placeholder="例如，两周后对比轮岗覆盖班次数量"
            />
          </label>
          <button className="btn primary" disabled={p.busy}>
            指派并提醒负责人
          </button>
        </form>
      )}
      {r.actions.map((a) => (
        <div key={a.id} className="panel sv-stack">
          <h3>{a.title}</h3>
          <p>
            {a.name} · {time(a.due)} 前复盘
          </p>
          <small>复盘指标 · {a.metric}</small>
          {a.completed ? (
            <div className="sv-note">已复盘 · {a.review}</div>
          ) : a.owner === p.user.id ? (
            <form
              className="sv-stack"
              onSubmit={(e) => {
                e.preventDefault()
                const review = new FormData(e.currentTarget).get('review')
                p.run(async () => {
                  await api('/survey/review/' + a.id, { review })
                  await reload()
                  p.toast('已完成复盘')
                })
              }}
            >
              <label>
                复盘记录
                <textarea
                  name="review"
                  required
                  maxLength={400}
                  placeholder="只记录流程和改进结果，请勿填写个人信息"
                />
              </label>
              <button className="btn" disabled={p.busy}>
                完成复盘
              </button>
            </form>
          ) : (
            <span className="sv-tag">等待负责人复盘</span>
          )}
        </div>
      ))}
      {!adding && !r.actions.length && <Empty>还没有改善事项。可以从团辅建议中选择一件小事开始。</Empty>}
    </div>
  )
}
function SurveyHome(p: Common) {
  const member = p.user.role === 'employee',
    union = p.user.role === 'union'
  const tabs = member
    ? ['工会邀请', '私人自测', '我的记录']
    : union
      ? ['部门报告', '模板库', '我的草稿', '待审区']
      : ['部门报告']
  const [tab, index] = useState(0)
  const [search, filter] = useState('')
  const [status, only] = useState('')
  const name = tabs[tab]
  const data = p.data
  const matches = (s: string) => s.toLowerCase().includes(search.trim().toLowerCase())
  const items: Form[] = (
    name === '我的草稿' ? data.drafts : name === '待审区' ? data.pending : data.library || []
  ).filter((f) => matches([f.title, f.audience, f.category, f.source].join(' ')))
  const mine = data.mine?.filter((r) => matches(r.title))
  const needsReview = (r: Batch) => !!r.actions?.some((a) => !a.completed)
  const batches = data.batches
    ?.filter(
      (r) =>
        matches([r.title, r.dept, r.period].join(' ')) &&
        (!status || r.state === status || (status === '待复盘' && needsReview(r))),
    )
    .sort((a, b) => Number(needsReview(b)) - Number(needsReview(a)))
  const start = (f: Form, batch?: string) => {
    const existing = data.mine.find((r) =>
      batch ? r.batch === batch : !r.batch && r.template === f.id && !r.submitted,
    )
    if (existing) openEntry(existing.id)
    else p.show({ type: 'entry', entry: own(f, batch) })
  }
  const openEntry = (id: string) =>
    p.run(async () => p.show({ type: 'entry', entry: await api('/survey/entry/' + id) }))
  const setTab = (i: number) => {
    index(i)
    filter('')
    only('')
  }
  return (
    <div className="sv-stack sv-home">
      <div className="sv-title">
        <h1>{member ? '我的测评' : union ? '问卷与报告' : '部门关爱报告'}</h1>
        {union && (
          <button className="btn primary" onClick={() => p.show({ type: 'draft' })}>
            <Plus size={17} />
            新建问卷
          </button>
        )}
        {member && (
          <span className="sv-tag">
            <LockKeyhole size={14} />
            个人报告仅自己可见
          </span>
        )}
      </div>
      {tabs.length > 1 && (
        <div className="sv-tabs" aria-label="测评栏目">
          {tabs.map((t, i) => (
            <button key={t} aria-pressed={tab === i} onClick={() => setTab(i)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {name !== '工会邀请' && (
        <div className="sv-row">
          <label className="sv-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="搜索"
              placeholder={name === '部门报告' ? '搜索部门、季度或问卷' : '搜索标题或岗位'}
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          {name === '部门报告' && (
            <select aria-label="报告状态" value={status} onChange={(e) => only(e.target.value)}>
              <option value="">全部状态</option>
              {(union ? ['已出报告', '待复盘', '收集中', '已安排', '已保护'] : ['待复盘']).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
        </div>
      )}
      <div className="sv-stack sv-appear" key={tab}>
        {name === '工会邀请' ? (
          <>
            {data.invitations.map((v) => {
              const existing = data.mine.find((r) => r.batch === v.id)
              return (
                <div className="sv-hero sv-invite" key={v.id}>
                  <div className="sv-stack">
                    <small>
                      <CalendarDays size={15} /> {v.period}　{time(v.ends)} 截止
                    </small>
                    <h2>{v.data.title}</h2>
                    <p>{v.data.purpose}</p>
                    <div className="sv-row">
                      <button className="btn primary" disabled={p.busy} onClick={() => start(v.data, v.id)}>
                        {existing?.submitted ? '查看个人报告' : existing ? '继续填写' : '查看并填写'}
                        <ArrowRight size={16} />
                      </button>
                      <small>{v.data.questions.length} 项 · 自愿参与</small>
                    </div>
                  </div>
                  <Artwork />
                </div>
              )
            })}
            {!data.invitations.length && (
              <Empty>暂时没有进行中的邀请。也可以按自己的节奏，做一次私人自测。</Empty>
            )}
            <div className="sv-note">
              <ShieldCheck size={21} />
              工会与单位正职只能在截止后查看满 {data.threshold} 人的部门汇总。私人自测不参与任何汇总。
            </div>
            <div className="sv-title">
              <h2>和工作有关的小事</h2>
              <button className="sv-link" onClick={() => setTab(1)}>
                全部自测
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="sv-list">
              {[
                ...data.library.filter((f) => f.audience === p.user.job),
                ...data.library.filter((f) => f.audience === '全岗位'),
              ]
                .slice(0, 3)
                .map((f) => (
                  <button key={f.id} className="sv-item" onClick={() => start(f)}>
                    <span className="sv-icon">
                      <FileText size={21} />
                    </span>
                    <div>
                      <strong>{f.title}</strong>
                      <small>
                        {f.audience} · {f.category} · {f.questions.length} 项
                      </small>
                    </div>
                    <ChevronRight size={18} />
                  </button>
                ))}
            </div>
          </>
        ) : name === '我的记录' ? (
          <div className="sv-list">
            {mine.map((m) => {
              const expired = m.batch && !m.submitted && !data.invitations.some((v) => v.id === m.batch)
              return (
                <button key={m.id} className="sv-item" onClick={() => openEntry(m.id)}>
                  <span className="sv-icon">
                    {m.submitted ? <CheckCircle2 size={21} /> : <FileText size={21} />}
                  </span>
                  <div>
                    <strong>{m.title}</strong>
                    <small>
                      {m.batch ? '工会邀请' : '私人自测'} · {time(m.updated)}
                    </small>
                  </div>
                  <span className="sv-tag">{m.submitted ? '查看报告' : expired ? '已截止' : '继续填写'}</span>
                  <ChevronRight size={16} />
                </button>
              )
            })}
            {!mine.length && <Empty>没有匹配的记录。保存进度后可在这里继续。</Empty>}
          </div>
        ) : name === '部门报告' ? (
          <>
            <p className="muted">
              截止后，每部门满 {data.threshold} 人才出具汇总。
              {union ? '未达门槛的批次只显示「已保护」。' : '这里只显示本单位已达标的报告。'}
            </p>
            <div className="sv-list">
              {batches.map((b) => {
                const waiting = b.actions?.filter((a) => !a.completed).length
                return (
                  <button
                    key={b.id}
                    className="sv-item sv-batch"
                    disabled={!b.n || p.busy}
                    onClick={() =>
                      p.run(async () =>
                        p.show({ type: 'report', report: await api('/survey/report/' + b.id) }),
                      )
                    }
                  >
                    <div>
                      <strong>
                        {b.dept}　{b.title}
                      </strong>
                      <small>
                        {b.period} · {time(b.ends)} 截止
                      </small>
                    </div>
                    {b.n && (
                      <span>
                        {b.n} 份　均值 {b.avg?.toFixed(1)}
                      </span>
                    )}
                    <span className={'sv-tag' + (waiting ? ' sv-warm' : '')}>
                      {waiting ? waiting + ' 项待复盘' : b.state}
                    </span>
                    {b.n ? <ChevronRight size={17} /> : <LockKeyhole size={15} />}
                  </button>
                )
              })}
              {!batches.length && <Empty>还没有符合条件的报告。</Empty>}
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              {name === '待审区'
                ? '标准量表仅列原始资料。中文版本、电子化许可与专业审核完成前，题项和计分均锁定。'
                : member
                  ? '只有自己可以看到，随时可以删除。'
                  : '仅用于了解岗位支持需求，不作医学分级。'}
              　共 {items.length} 份
            </p>
            <div className="sv-list">
              {items.map((f) =>
                f.locked ? (
                  <section className="sv-reference" key={f.id}>
                    <h3>{f.title}</h3>
                    <Info form={f} />
                  </section>
                ) : (
                  <button
                    key={f.id}
                    className="sv-item"
                    onClick={() => (member ? start(f) : p.show({ type: 'preview', form: f }))}
                  >
                    <span className="sv-icon">
                      <ClipboardList size={21} />
                    </span>
                    <div>
                      <strong>{f.title}</strong>
                      <small>
                        {f.audience} · {f.category} · {f.questions.length} 项 · {f.version}
                      </small>
                    </div>
                    <ChevronRight size={17} />
                  </button>
                ),
              )}
              {!items.length && (
                <Empty>
                  没有匹配的问卷。{name === '我的草稿' ? '可以新建问卷或复用模板。' : '试试更短的关键词。'}
                </Empty>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
function Surveys(props: PageProps) {
  const [data, setData] = useState<List>()
  const [detail, setDetail] = useState<Detail>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = async () => setData(await api<List>('/survey/list'))
  const run: Work = async (fn) => {
    setError('')
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    run(refresh)
  }, [])
  const scroll = () => window.scrollTo({ top: 0, behavior: 'instant' })
  const back = () => {
    setError('')
    setDetail(undefined)
    scroll()
  }
  const show = (next: Detail) => {
    setError('')
    setDetail(next)
    scroll()
  }
  if (!data)
    return (
      <div className="survey">
        {error ? (
          <div className="sv-note" role="alert">
            {error}
            <button className="btn" onClick={() => run(refresh)}>
              重试
            </button>
          </div>
        ) : (
          <p role="status">正在打开测评中心…</p>
        )}
      </div>
    )
  const p = { ...props, run, busy, refresh, show, back, data }
  return (
    <div className="survey">
      {error && (
        <div className="sv-error" role="alert">
          {error}
          <button aria-label="关闭提示" onClick={() => setError('')}>
            <X size={16} />
          </button>
        </div>
      )}
      <div hidden={!!detail}>
        <SurveyHome {...p} />
      </div>
      {detail?.type === 'draft' ? (
        <Editor {...p} form={detail.form} />
      ) : detail?.type === 'entry' ? (
        <Answer {...p} item={detail.entry} />
      ) : detail?.type === 'preview' ? (
        <Preview {...p} form={detail.form} />
      ) : detail?.type === 'report' ? (
        <ReportView {...p} report={detail.report} />
      ) : null}
    </div>
  )
}
export default function Survey(p: PageProps) {
  return p.route === 'care' ? <Care key={p.user.id} {...p} /> : <Surveys key={p.user.id} {...p} />
}
