import { useEffect, useState } from 'react'
import { ArrowRight, ChevronRight, Clock3, ShieldCheck, X } from 'lucide-react'
import { api, type PageProps } from './shared'
import { Back, Empty, inputTime, instant, time } from './survey-ui'

type Request = { id: string; rev: number; name: string; state: string; created: number; expires: number }
type RecordItem = { time: number; actor: string; state: string; when?: number; note?: string }
type Detail = Request & {
  active: boolean
  details?: { purpose: string; contact?: string; history: RecordItem[] }
}
type Data = { people: { id: string; name: string }[]; purposes: string[]; requests: Request[] }
type Work = (fn: () => Promise<void>) => Promise<void>

function Consent({
  data,
  busy,
  send,
  back,
}: {
  data: Data
  busy: boolean
  send: (value: unknown) => void
  back: () => void
}) {
  const [recipient, setRecipient] = useState('')
  const [purpose, setPurpose] = useState(data.purposes[0])
  const [contact, setContact] = useState('')
  const [days, setDays] = useState(3)
  const [consent, setConsent] = useState(false)
  const name = data.people.find((p) => p.id === recipient)?.name
  return (
    <div className="sv-narrow sv-appear">
      <Back back={back} label="返回关爱服务" />
      <h1>授权联系</h1>
      <p>请只提供愿意分享的联系方式。专员会在你授权的范围内跟进。这里不提供紧急响应。</p>
      <form
        className="panel sv-stack"
        onSubmit={(e) => {
          e.preventDefault()
          send({ recipient, purpose, contact, days, consent })
        }}
        onChange={(e) => {
          if (!(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) setConsent(false)
        }}
      >
        <label>
          指定专员
          <select required value={recipient} onChange={(e) => setRecipient(e.target.value)}>
            <option value="">请选择接收人</option>
            {data.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · 关爱专员
              </option>
            ))}
          </select>
        </label>
        <label>
          用途
          <select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            {data.purposes.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          联系方法
          <input
            autoComplete="off"
            placeholder="例如，工作日午间拨打分机 8012"
            maxLength={80}
            value={contact}
            required
            onChange={(e) => setContact(e.target.value)}
          />
        </label>
        <label>
          授权期限
          <select value={days} onChange={(e) => setDays(+e.target.value)}>
            {[1, 3, 7, 14].map((n) => (
              <option key={n} value={n}>
                {n} 天
              </option>
            ))}
          </select>
        </label>
        <div className="sv-note">
          <ShieldCheck size={20} />
          <span>
            只向{name ? '「' + name + '」' : '所选专员'}
            开放用途、联系方法、申请时间、期限和办理进度。对话、沙盘、答卷和报告不会一并发送。你可以在本次申请中随时撤回。办结、撤回或到期后专员无法继续查看。转介安排只在站内登记，不会将资料发送给外部机构。
          </span>
        </div>
        <label className="sv-check">
          <input required type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          我已阅读并同意本次授权
        </label>
        <button className="btn primary" disabled={busy || !consent || !recipient || !contact.trim()}>
          确认授权并发起申请
        </button>
      </form>
    </div>
  )
}
function Progress({
  item,
  member,
  busy,
  change,
  back,
}: {
  item: Detail
  member: boolean
  busy: boolean
  change: (action: string, fields?: object) => void
  back: () => void
}) {
  const [mode, edit] = useState('')
  const [when, setWhen] = useState(inputTime(Math.min(Date.now() + 86400000, item.expires - 3600000)))
  const [note, setNote] = useState('')
  const info = item.details
  const awaiting = item.state === '待接收'
  return (
    <div className="sv-narrow sv-appear">
      <Back back={back} label="返回申请列表" />
      <div className="sv-title">
        <h1>{info?.purpose || '申请进度'}</h1>
        <span className="sv-tag">{item.state}</span>
      </div>
      <div className="panel sv-stack">
        <p>接收人 · {item.name}（关爱专员）</p>
        {info?.contact && (
          <p>
            联系方法 · <strong>{info.contact}</strong>
          </p>
        )}
        <small>
          {time(item.created)} 申请　{time(item.expires)} 到期
        </small>
        {!info ? (
          <div className="sv-note">授权已结束，联系方法和办理详情已清除。</div>
        ) : (
          <ol className="sv-timeline">
            {info.history.map((v, i) => (
              <li key={i}>
                <strong>{v.state}</strong>
                <small>
                  {v.actor} · {time(v.time)}
                </small>
                {v.when && <p>预约时间 · {time(v.when)}</p>}
                {v.note && <p>{v.note}</p>}
              </li>
            ))}
          </ol>
        )}
      </div>
      {item.active && info && (
        <>
          <div className="sv-row">
            {awaiting && !member && (
              <button className="btn primary" disabled={busy} onClick={() => change('accept')}>
                接收申请
              </button>
            )}
            {!awaiting && !member && (
              <>
                <button className="btn primary" onClick={() => edit('book')}>
                  {item.state === '已接收' ? '安排预约' : '调整预约'}
                </button>
                {info.purpose.endsWith('安排专业转介') && (
                  <button className="btn" onClick={() => edit('refer')}>
                    登记转介安排
                  </button>
                )}
              </>
            )}
            {member && item.state === '已预约' && (
              <button className="btn primary" disabled={busy} onClick={() => change('confirm')}>
                确认预约
              </button>
            )}
            {member && !awaiting && (
              <button className="btn" onClick={() => edit('move')}>
                申请改约
              </button>
            )}
            {!awaiting && (
              <button className="btn" onClick={() => edit('close')}>
                办结
              </button>
            )}
            {member && (
              <button className="btn danger" onClick={() => edit('revoke')}>
                撤回授权
              </button>
            )}
          </div>
          {mode && (
            <form
              className="panel sv-stack sv-appear"
              onSubmit={(e) => {
                e.preventDefault()
                change(mode, { when: ['book', 'move'].includes(mode) ? instant(when) : undefined, note })
              }}
            >
              {['book', 'move'].includes(mode) && (
                <label>
                  预约时间（北京时间）
                  <input
                    type="datetime-local"
                    required
                    value={when}
                    onChange={(e) => setWhen(e.target.value)}
                  />
                </label>
              )}
              {['book', 'refer'].includes(mode) && (
                <label>
                  {mode === 'refer' ? '转介机构、人工预约方式与跟进安排' : '地点或接洽方式'}
                  <textarea
                    value={note}
                    required
                    maxLength={160}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="仅登记已协商的安排，不填写诊断、病史或其他敏感信息"
                  />
                </label>
              )}
              {mode === 'refer' && <p>只把上述安排反馈给申请人，不会代为向外部机构预约或发送数据。</p>}
              {mode === 'close' && <p>请确认已完成沟通。办结后专员无法再次打开申请。</p>}
              {mode === 'revoke' && <p>立即收回专员访问权限并清除本次申请详情。已发生的人工联络无法撤销。</p>}
              <div className="sv-row">
                <button className="btn primary" disabled={busy}>
                  确认{mode === 'revoke' ? '撤回' : mode === 'close' ? '办结' : '提交'}
                </button>
                <button type="button" className="btn" onClick={() => edit('')}>
                  取消
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  )
}
export default function Care({ user, toast }: PageProps) {
  const member = user.role === 'employee'
  const [data, setData] = useState<Data>()
  const [detail, setDetail] = useState<Detail>()
  const [composing, compose] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const run: Work = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const refresh = async () => setData(await api<Data>('/survey/care'))
  const back = () => {
    setDetail(undefined)
    compose(false)
    setError('')
    window.scrollTo(0, 0)
  }
  const open = async (id: string) => {
    setDetail(await api<Detail>('/survey/care/detail/' + id))
    compose(false)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    run(refresh)
  }, [])
  // A specialist must not keep viewing cached details while offline or after the tab is hidden.
  useEffect(() => {
    if (!detail || !detail.active) return
    const abort = new AbortController()
    const { signal } = abort
    const invalidate = () => {
      if (signal.aborted) return
      abort.abort()
      setDetail((current) => (current === detail ? undefined : current))
      refresh().catch(() => setData(undefined))
    }
    const hide = () => {
      if (!member && document.hidden) invalidate()
    }
    const timeout = setTimeout(invalidate, Math.max(0, detail.expires - Date.now()))
    const watch = async () => {
      while (!signal.aborted) {
        try {
          const result = await api(
            '/survey/care/watch/' + detail.id + '?rev=' + detail.rev,
            undefined,
            AbortSignal.any([signal, AbortSignal.timeout(20000)]),
          )
          if (result.changed) invalidate()
        } catch {
          if (!signal.aborted) {
            invalidate()
            setError('授权状态无法核验，请重新打开申请。')
          }
        }
      }
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('offline', invalidate)
    watch()
    return () => {
      abort.abort()
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('offline', invalidate)
    }
  }, [detail, member])
  const items = data?.requests.filter((r) => !filter || r.state === filter) || []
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
      {!data ? (
        error ? (
          <button className="btn" onClick={() => run(refresh)}>
            重试
          </button>
        ) : (
          <p role="status">正在检查授权…</p>
        )
      ) : composing ? (
        <Consent
          data={data}
          busy={busy}
          back={back}
          send={(value) =>
            run(async () => {
              const result = await api('/survey/care/request', value)
              await refresh()
              await open(result.id)
              toast('已向指定专员发送站内提醒')
            })
          }
        />
      ) : detail ? (
        <Progress
          key={detail.rev}
          item={detail}
          member={member}
          busy={busy}
          back={back}
          change={(action, fields) =>
            run(async () => {
              const result = await api('/survey/care/change/' + detail.id, {
                ...fields,
                action,
                rev: detail.rev,
              })
              back()
              await refresh()
              if (!['revoke', 'close'].includes(action)) await open(detail.id)
              toast(result.state)
            })
          }
        />
      ) : (
        <div className="sv-stack sv-appear">
          <h1>{member ? '关爱服务' : '关爱工作台'}</h1>
          {member ? (
            <div className="sv-hero sv-stack">
              <h2>让一位专员联系我</h2>
              <p>可以先聊聊，也可以约定时间、了解专业转介。你来指定专员和联系方式，私人记录始终由你保管。</p>
              <div className="sv-row">
                <button className="btn primary" disabled={!data.people.length} onClick={() => compose(true)}>
                  选择专员 <ArrowRight size={16} />
                </button>
                <small>{data.people.length ? '需本人授权 · 非即时服务' : '暂时没有可用专员'}</small>
              </div>
            </div>
          ) : (
            <div className="sv-note">
              <ShieldCheck size={19} />
              仅显示员工授权给你且仍在办理中的申请。联系方式仅限约定用途，请勿另存或转发。
            </div>
          )}
          <div className="sv-title">
            <h2>{member ? '我的申请' : '授权申请'}</h2>
            <div className="sv-row">
              <select aria-label="申请状态" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">全部状态</option>
                {[...new Set(data.requests.map((r) => r.state))].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <button className="btn" onClick={() => run(refresh)}>
                刷新
              </button>
            </div>
          </div>
          <div className="sv-list">
            {items.map((r) => (
              <button key={r.id} className="sv-item" disabled={busy} onClick={() => run(() => open(r.id))}>
                <span className="sv-icon">
                  <Clock3 size={19} />
                </span>
                <div>
                  <strong>{member ? r.name + ' · 关爱专员' : '申请 ' + r.id.slice(0, 6)}</strong>
                  <small>{time(r.created)} 发起</small>
                </div>
                <span className={'sv-tag' + (r.state === '待接收' ? ' sv-warm' : '')}>{r.state}</span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!items.length && (
              <Empty>
                {member ? '还没有匹配的申请。需要时可以从上方选择专员。' : '暂无符合条件的授权申请。'}
              </Empty>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
