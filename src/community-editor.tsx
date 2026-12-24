import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CircleCheck, ShieldCheck, X } from 'lucide-react'
import { localTime } from './shared'
import type { Activity, CommunityData, Editor, Run } from './community-types'

const wallPrivacy = '全公司员工与工会都能看到正文。请隐去姓名、部门、工单、客户资料和联系方式。'
const localInput = (time: number) =>
  new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const timestamp = (value: string) => new Date(value).getTime()
const nextEvening = (days: number) => new Date(Date.now() + days * 86400_000).setHours(18, 0, 0, 0)
const after = (days: number) => localInput(days ? nextEvening(days) : Date.now())
function Options({ items }: { items: string[] }) {
  return (
    <>
      {items.map((i) => (
        <option key={i} value={i}>
          {i}
        </option>
      ))}
    </>
  )
}
function ActivityFields({ e, scope }: { e: Activity; scope: string[] }) {
  return (
    <>
      <label>
        活动名称
        <input name="title" required maxLength={100} defaultValue={e.title} />
      </label>
      <label>
        活动介绍
        <textarea name="description" required maxLength={3000} rows={5} defaultValue={e.body} />
      </label>
      <label>
        集合地点
        <input name="place" required maxLength={100} defaultValue={e.place} />
      </label>
      <label>
        开始时间
        <input
          name="starts"
          type="datetime-local"
          required
          min={after(0)}
          defaultValue={localInput(e.starts)}
        />
      </label>
      <div className="cm-pair">
        <label>
          时长（分钟）
          <input name="minutes" type="number" min={5} max={720} required defaultValue={e.minutes} />
        </label>
        <label>
          名额（人）
          <input
            name="capacity"
            type="number"
            min={Math.max(1, e.signed)}
            max={5000}
            required
            defaultValue={e.seats}
          />
        </label>
      </div>
      <label>
        参与范围
        <select name="dept" defaultValue={e.dept}>
          <Options items={e.poll || e.stage === '报名中' ? [e.dept] : scope} />
        </select>
      </label>
    </>
  )
}

type Props = {
  editor: Editor
  data: CommunityData
  busy: boolean
  error: string
  run: Run
  close: () => void
  jump: (tab: '投票' | '活动', id: string) => void
}

export function CommunityEditor({ editor: m, data, busy, error, run, close, jump }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState<Record<string, string> | null>(null)
  const [optionCount, setOptionCount] = useState(2)
  const [choice, setChoice] = useState(0)
  const [stars, setStars] = useState(0)
  const [stage, setStage] = useState('报名中')
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  const e = 'e' in m ? m.e : undefined
  const poll = m.name === '新建活动' ? m.p : undefined
  const winners =
    poll?.results?.counts.flatMap((n, i) => (n === Math.max(...poll.results!.counts) ? [i] : [])) || []
  const winner = winners[choice]
  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    if (busy) return
    const form = new FormData(ev.currentTarget)
    const fields = Object.fromEntries(form.entries()) as Record<string, string>
    const v = e ? { id: e.id, version: e.version } : {}
    const { name } = m
    if ((name === '发起投票' || name === '变更活动') && !preview) {
      setPreview(fields)
      if (dialog.current) dialog.current.scrollTop = 0
      return
    }
    const values = preview || fields
    const next =
      (tab: '投票' | '活动') =>
      ({ id }: { id: string }) =>
        jump(tab, id)
    switch (m.name) {
      case '匿名许愿':
        return run('note', fields, '心愿已匿名发布', ({ id }) => document.getElementById('cm-' + id)?.focus())
      case '移除内容':
        return run('delete', { id: m.n.id }, '已移除')
      case '举报内容':
        return run('flag', { ...fields, id: m.n.id }, '举报已送交工会')
      case '处置举报':
        return run('moderate', { ids: m.ids, action: m.action }, '举报已处理')
      case '回应心愿':
        return run('reply', { ...fields, id: m.w.id }, '回应已更新')
      case '发起投票':
        return run(
          'poll',
          {
            title: values.title,
            options: Array.from({ length: optionCount }, (_, i) => values['opt' + i]),
            note: m.w?.id,
            ends: timestamp(values.ends),
            multi: values.multi === '多选',
            named: values.named === '实名',
            visibility: values.visibility,
            dept: values.dept,
          },
          '投票已发起',
          next('投票'),
        )
      case '提前截止':
        return run('close', { id: m.p.id }, '已截止并完成计票')
      case '新建活动':
      case '变更活动':
      case '编辑草稿':
        return run(
          name === '新建活动' ? 'event' : 'edit',
          {
            ...v,
            ...values,
            poll: poll?.id,
            choice: winner,
            starts: timestamp(values.starts),
            minutes: Number(values.minutes),
            capacity: Number(values.capacity),
          },
          name === '变更活动' ? '变更已保存，已通知报名和候补同事' : '活动已存为草稿',
          name === '新建活动' ? next('活动') : undefined,
        )
      case '取消报名':
        return run('withdraw', { ...v }, '已取消报名')
      case '满意度反馈':
        return run('feedback', { ...v, ...fields, stars }, '已收到匿名反馈')
      case '签到':
        return run('checkin', { ...v, code: fields.code }, '签到成功')
      default: {
        const target = {
          提交审核: '待审核',
          审核活动: stage,
          开放签到: '签到中',
          结束活动: '已结束',
          取消活动: '已取消',
          发布复盘: '已复盘',
        }[m.name]
        return run(
          'stage',
          { ...v, ...fields, stage: target },
          target === '草稿' ? '已退回草稿' : target === '报名中' ? '已审核发布' : '活动状态已更新',
        )
      }
    }
  }
  const primary =
    (
      {
        匿名许愿: '匿名发布',
        移除内容: '永久移除',
        举报内容: '匿名举报',
        回应心愿: '发布回应',
        处置举报: m.name === '处置举报' ? '确认' + m.action : '',
        发起投票: preview ? '确认发布' : '预览投票',
        提前截止: '确认截止',
        新建活动: '保存草稿',
        编辑草稿: '保存草稿',
        变更活动: preview ? '确认变更并通知' : '预览变更',
        取消报名: '确认取消',
        满意度反馈: '匿名提交',
        审核活动: stage === '报名中' ? '审核通过并发布' : '退回修改',
      } as Partial<Record<Editor['name'], string>>
    )[m.name] || m.name
  const destructive =
    ['移除内容', '取消报名', '取消活动'].includes(m.name) || (m.name === '处置举报' && m.action === '移除')
  return (
    <dialog
      className="cm-dialog"
      ref={dialog}
      aria-labelledby="cm-heading"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <form onSubmit={submit}>
        <header>
          <h2 id="cm-heading">{preview ? '确认发布内容' : m.name}</h2>
          <button type="button" aria-label="关闭弹窗" className="cm-icon" disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </header>
        <section hidden={!!preview}>
          {m.name === '匿名许愿' && (
            <>
              <p className="cm-tip">
                <ShieldCheck size={18} />
                {wallPrivacy}
              </p>
              <label>
                想让哪件小事变得更好？
                <textarea
                  autoFocus
                  rows={5}
                  required
                  name="body"
                  placeholder="写下遇到的困难，或想和同事一起做的事…"
                  maxLength={350}
                />
              </label>
            </>
          )}
          {'n' in m && <p className="cm-excerpt">{m.n.body}</p>}
          {m.name === '移除内容' && (
            <p>移除后无法恢复。删除原心愿也会移除该心愿下的全部留言，已发起的投票与活动仍会保留。</p>
          )}
          {m.name === '举报内容' && (
            <label>
              举报原因
              <select name="reason">
                <Options items={data.flagReasons} />
              </select>
            </label>
          )}
          {m.name === '处置举报' && (
            <p>
              共 {m.ids.length} 条举报。
              {m.action === '移除'
                ? '移除相关内容后无法恢复，若涉及原心愿，其下的留言也会移除。'
                : '保留原内容，并将针对同一内容的所有待处理举报标为已处理。'}
            </p>
          )}
          {m.name === '回应心愿' && (
            <>
              <p className="cm-excerpt">{m.w.body}</p>
              <label>
                办理进度
                <select name="state" defaultValue={m.w.reply ? m.w.state : '已回应'}>
                  <Options items={data.progress.slice(1)} />
                </select>
              </label>
              <label>
                公开回应
                <textarea
                  rows={5}
                  name="reply"
                  defaultValue={m.w.reply}
                  required
                  maxLength={400}
                  placeholder="说明已做的工作，以及下一次更新的时间"
                />
              </label>
            </>
          )}
          {m.name === '发起投票' && (
            <>
              {m.w && (
                <>
                  <p className="cm-excerpt">{m.w.body}</p>
                  <p className="cm-tip">请只提炼共同需求。避免引用原话、姓名、工号和具体班组信息。</p>
                </>
              )}
              <label>
                议题
                <input
                  autoFocus
                  name="title"
                  required
                  maxLength={100}
                  placeholder="你想如何度过午休的十分钟？"
                />
              </label>
              {Array.from({ length: optionCount }, (_, i) => (
                <label key={i}>
                  选项 {i + 1}
                  <input name={'opt' + i} required maxLength={80} />
                </label>
              ))}
              <div className="cm-row">
                {optionCount < 8 && (
                  <button type="button" onClick={() => setOptionCount((n) => n + 1)}>
                    添加选项
                  </button>
                )}
                {optionCount > 2 && (
                  <button type="button" onClick={() => setOptionCount((n) => n - 1)}>
                    移除末项
                  </button>
                )}
              </div>
              <div className="cm-pair">
                <label>
                  投票方式
                  <select name="named">
                    <Options items={['匿名', '实名']} />
                  </select>
                </label>
                <label>
                  可选数量
                  <select name="multi">
                    <Options items={['单选', '多选']} />
                  </select>
                </label>
              </div>
              <label>
                参与范围
                <select name="dept">
                  <Options items={data.scope} />
                </select>
              </label>
              <label>
                截止时间
                <input name="ends" type="datetime-local" required min={after(0)} defaultValue={after(3)} />
              </label>
              <label>
                截止后结果可见范围
                <select name="visibility">
                  <Options items={data.visibility} />
                </select>
              </label>
              <p className="muted">工会始终可见截止后的结果。实名投票只对工会显示姓名与所选项。</p>
            </>
          )}
          {m.name === '提前截止' && (
            <p>将立即停止「{m.p.title}」收票，按已设置的范围发布结果。截止后不能重开。</p>
          )}
          {m.name === '新建活动' && (
            <>
              {poll && (
                <label>
                  票选优先项
                  <select value={choice} onChange={(ev) => setChoice(+ev.target.value)}>
                    {winners.map((i, j) => (
                      <option value={j} key={i}>
                        {poll.options[i]}（{poll.results?.counts[i]} 票）
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <ActivityFields
                key={choice}
                scope={data.scope}
                e={
                  {
                    poll: poll?.id || null,
                    title: poll?.options[winner] || '',
                    body: '',
                    dept: poll?.dept || '全公司',
                    place: '',
                    starts: nextEvening(7),
                    minutes: 45,
                    seats: 20,
                    signed: 0,
                  } as Activity
                }
              />
            </>
          )}
          {(m.name === '编辑草稿' || m.name === '变更活动') && <ActivityFields e={m.e} scope={data.scope} />}
          {e && !['编辑草稿', '变更活动'].includes(m.name) && (
            <div className="cm-excerpt">
              <strong>{e.title}</strong>
              <br />
              {localTime(e.starts)}　{e.minutes} 分钟
              <br />
              {e.place}　{e.dept}　{e.seats} 个名额
              {['审核活动', '提交审核'].includes(m.name) && <p>{e.body}</p>}
            </div>
          )}
          {m.name === '提交审核' && <p>进入待审核列表。工会审核通过后，范围内员工才可见。</p>}
          {m.name === '审核活动' && (
            <label>
              审核决定
              <select value={stage} onChange={(ev) => setStage(ev.target.value)}>
                <option value="报名中">通过并开放报名</option>
                <option value="草稿">退回草稿修改</option>
              </select>
            </label>
          )}
          {m.name === '签到' && (
            <label>
              现场签到码
              <input
                name="code"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                placeholder="请输入现场公布的六位数字"
              />
            </label>
          )}
          {m.name === '开放签到' && (
            <p>确认活动已在现场开始。报名与候补将截止，页面会向工会显示签到码。请仅在现场展示。</p>
          )}
          {m.name === '结束活动' && <p>确认结束后签到码失效，已签到的同事可以提交匿名反馈。</p>}
          {m.name === '取消报名' && <p>确认退出本次活动？如有候补同事，空出的名额将自动顺延。</p>}
          {m.name === '取消活动' && <p>将关闭报名，通知已报名及候补的同事。此操作不可撤销。</p>}
          {m.name === '满意度反馈' && (
            <>
              <p className="cm-tip">仅工会在收到至少 5 份反馈后可见汇总和匿名建议。请勿填写个人信息。</p>
              <fieldset className="cm-rating">
                <legend>这次活动是否让你满意？</legend>
                {['很不满意', '不满意', '一般', '满意', '很满意'].map((text, i) => (
                  <label key={text}>
                    <input
                      type="radio"
                      checked={stars === i + 1}
                      onChange={() => setStars(i + 1)}
                      required
                      name="stars"
                    />
                    <b>{i + 1}</b>
                    {text}
                  </label>
                ))}
              </fieldset>
              <label>
                改进建议（选填）
                <textarea name="body" rows={3} maxLength={180} />
              </label>
            </>
          )}
          {m.name === '发布复盘' && (
            <>
              <p>发布后将停止接收反馈，并把复盘同步到原心愿。避免引用个别同事的原话。</p>
              <label>
                公开复盘
                <textarea
                  rows={6}
                  name="summary"
                  required
                  maxLength={600}
                  placeholder="这次做了什么，接下来有什么调整？"
                />
              </label>
            </>
          )}
        </section>
        {preview && (
          <div className="cm-preview">
            <h3>{preview.title}</h3>
            {m.name === '发起投票' ? (
              <>
                <p>
                  {preview.dept}　{preview.named} · {preview.multi}
                </p>
                <ol>
                  {Array.from({ length: optionCount }, (_, i) => (
                    <li key={i}>{preview['opt' + i]}</li>
                  ))}
                </ol>
                <p>
                  {localTime(timestamp(preview.ends))} 截止，结果对{preview.visibility.replace('仅', '')}可见
                  {preview.visibility === '仅工会' ? '' : '（含工会）'}。
                </p>
              </>
            ) : (
              <>
                <p>{preview.description}</p>
                <p>
                  {localTime(timestamp(preview.starts))}　{preview.minutes} 分钟
                  <br />
                  {preview.place}　{preview.capacity} 个名额
                </p>
                <p className="cm-tip">将通知所有报名和候补同事。增加名额会按候补顺序自动递补。</p>
              </>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="cm-error">
            {error}
          </p>
        )}
        <footer>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => (preview ? setPreview(null) : close())}
          >
            {preview ? '返回编辑' : '返回'}
          </button>
          <button type="submit" className={'btn ' + (destructive ? 'danger' : 'primary')} disabled={busy}>
            {!busy && preview && <CircleCheck size={16} />}
            {busy ? '正在处理…' : primary}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
