import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Flag,
  Heart,
  ListChecks,
  MapPin,
  MessageCircle,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UsersRound,
  Vote,
} from 'lucide-react'
import { api, localTime, type PageProps } from './shared'
import { CommunityEditor } from './community-editor'
import type { CommunityData, Activity, Editor, Note, Poll, Run, Wish } from './community-types'
import './community.css'

type Tab = '心愿' | '举报' | '投票' | '活动'
type Open = (m: Editor) => void
type Jump = (tab: Tab, id?: string) => void
type View = { manager: boolean; busy: boolean; open: Open; run: Run; jump: Jump; data: CommunityData }
let link: { tab: Tab; id?: string } | undefined

function PaperBoat() {
  return (
    <svg className="cm-boat" width="180" height="116" viewBox="0 0 180 116" aria-hidden="true">
      <defs>
        <linearGradient id="cm-light" x2=".4" y2="1">
          <stop stopColor="#fffef5" />
          <stop offset="1" stopColor="#efddbc" />
        </linearGradient>
        <linearGradient id="cm-paper" x2=".4" y2=".95">
          <stop stopColor="#ffe1ad" />
          <stop offset="1" stopColor="#d68b59" />
        </linearGradient>
        <linearGradient id="cm-fold" x2="1" y2=".3">
          <stop stopColor="#cc8055" />
          <stop offset="1" stopColor="#904f33" />
        </linearGradient>
        <filter id="cm-grain">
          <feTurbulence type="fractalNoise" baseFrequency=".79" numOctaves="3" stitchTiles="stitch" />
          <feComposite in="SourceGraphic" operator="in" />
        </filter>
      </defs>
      <ellipse cx="91" cy="99" rx="66" ry="6" fill="#3b645727" />
      <ellipse cx="90" cy="99" rx="82" ry="12" fill="none" stroke="#5b93804f" />
      <g transform="rotate(-5 90 57)">
        <path d="M8 46 92 63 171 45 90 84Z" fill="url(#cm-fold)" />
        <path d="M32 70 95 6 144 72 87 85Z" fill="url(#cm-light)" />
        <path d="M95 6 104 80 145 72Z" fill="#d0bfa4" />
        <path d="M95 6 102 75" stroke="#fff8ed" strokeWidth="1.5" />
        <path d="M8 46 128 94 52 94Z" fill="url(#cm-paper)" />
        <path d="M171 45 52 94 128 94Z" fill="url(#cm-light)" />
        <path d="M8 46 128 94 52 94 171 45" fill="none" stroke="#fff6dc" strokeWidth="1.2" />
        <path
          d="M8 46 52 94 128 94 171 45 133 54 95 6 45 54Z"
          fill="#b3a78a"
          filter="url(#cm-grain)"
          opacity=".23"
        />
        <path d="M63 91 126 91 158 55" fill="none" stroke="#a17c55" strokeDasharray="2 3" />
      </g>
    </svg>
  )
}

function WallPost({ w, view }: { w: Wish; view: View }) {
  const { manager, busy, jump, open, run, data } = view
  const [expanded, setExpanded] = useState(false)
  const [comment, setComment] = useState('')
  const polls = data.polls.filter((p) => p.note === w.id)
  const action = (n: Note) =>
    manager ? null : n.mine ? (
      <button
        className="cm-icon"
        aria-label="移除我的内容"
        title="移除我的内容"
        onClick={() => open({ name: '移除内容', n })}
      >
        <Trash2 size={16} />
      </button>
    ) : (
      <button
        className="cm-icon"
        aria-label={n.flagged ? '已举报' : '举报内容'}
        title={n.flagged ? '已举报' : '举报内容'}
        disabled={n.flagged}
        onClick={() => open({ name: '举报内容', n })}
      >
        <Flag size={15} />
      </button>
    )
  return (
    <article id={'cm-' + w.id} tabIndex={-1} className="cm-post">
      <header className="cm-row">
        <span className={'cm-state ' + (w.state === '待回应' ? 'cm-warm' : '')}>{w.state}</span>
        {w.mine && <span>我的心愿</span>}
        <time>{w.day}</time>
        <span className="cm-flex" />
        {action(w)}
      </header>
      <p className="cm-text">{w.body}</p>
      {w.reply && (
        <div className="cm-answer">
          <b>工会回应</b>
          {w.reply}
        </div>
      )}
      {polls.map((p) => {
        const e = data.events.find((e) => e.poll === p.id)
        return (
          <div className="cm-track" key={p.id}>
            <button onClick={() => jump('投票', p.id)}>
              <Vote size={17} />
              <span>
                {p.closed ? '投票已结束' : '正在投票'}　{p.title}
              </span>
              <ChevronRight size={16} />
            </button>
            {e && (
              <button onClick={() => jump('活动', e.id)}>
                <CalendarDays size={17} />
                <span>
                  {e.stage}　{e.title}
                </span>
                <ChevronRight size={16} />
              </button>
            )}
            {e?.summary && (
              <p>
                <b>活动复盘</b>　{e.summary}
              </p>
            )}
          </div>
        )
      })}
      <div className="cm-row cm-reactions">
        {manager ? (
          <span className="cm-inline">
            <Heart size={17} />
            {w.likes}
          </span>
        ) : (
          <button
            className={'cm-like ' + (w.liked ? 'cm-liked' : '')}
            disabled={busy}
            aria-pressed={w.liked}
            aria-label={w.liked ? '取消点赞' : '点赞'}
            onClick={() => run('like', { id: w.id, like: !w.liked }, '')}
          >
            <Heart size={17} fill={w.liked ? 'currentColor' : 'none'} />
            {w.likes || '赞同'}
          </button>
        )}
        <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          <MessageCircle size={17} />
          {expanded ? '收起' : '留言'} {!!w.comments.length && w.comments.length}
        </button>
        {manager && (
          <>
            <span className="cm-flex" />
            <button onClick={() => open({ name: '回应心愿', w })}>{w.reply ? '更新办理' : '回应心愿'}</button>
            <button onClick={() => open({ name: '发起投票', w })}>发起投票</button>
          </>
        )}
      </div>
      {expanded && (
        <section className="cm-thread">
          {w.comments.map((n) => (
            <div key={n.id} className="cm-row">
              <span className="cm-flex">
                {n.mine && <b>我　</b>}
                {n.body}
              </span>
              {action(n)}
            </div>
          ))}
          {!w.comments.length && <p className="muted">暂时没有留言。</p>}
          {!manager && (
            <form
              onSubmit={async (ev) => {
                ev.preventDefault()
                if (await run('note', { body: comment, parent: w.id }, '留言已发布')) setComment('')
              }}
            >
              <input
                aria-label="匿名留言"
                required
                value={comment}
                maxLength={180}
                onChange={(ev) => setComment(ev.target.value)}
                placeholder="匿名留言，隐去姓名和联系方式"
              />
              <button className="btn" disabled={busy}>
                发布
              </button>
            </form>
          )}
        </section>
      )}
    </article>
  )
}

function Ballot({ p, view }: { p: Poll; view: View }) {
  const { manager, data, busy, jump, open, run } = view
  const [choices, setChoices] = useState<number[]>([])
  const [confirm, setConfirm] = useState(false)
  const canVote = !manager && !p.voted && !p.closed
  const e = data.events.find((e) => e.poll === p.id)
  return (
    <article className="cm-card panel" id={'cm-' + p.id} tabIndex={-1}>
      <header className="cm-row">
        <span className={'cm-state ' + (p.closed ? 'cm-dim' : '')}>
          {p.closed ? '已截止' : p.voted ? '已投票' : '投票中'}
        </span>
        <small>
          {p.dept} · {p.named ? '实名' : '匿名'}
          {p.multi ? '多选' : '单选'}
        </small>
      </header>
      <h2>{p.title}</h2>
      <p className="cm-meta">
        <Clock3 size={16} />
        {localTime(p.ends)} 截止
      </p>
      <div className="cm-options">
        {p.options.map((o, i) => {
          const marks = p.results?.counts[i] || 0
          return (
            <label key={o} className={canVote ? 'cm-selectable' : ''}>
              {p.results && (
                <span style={{ width: (p.results.total ? (100 * marks) / p.results.total : 0) + '%' }} />
              )}
              {canVote && (
                <input
                  type={p.multi ? 'checkbox' : 'radio'}
                  name={p.id}
                  checked={choices.includes(i)}
                  onChange={(ev) =>
                    setChoices(
                      !p.multi ? [i] : ev.target.checked ? [...choices, i] : choices.filter((n) => n !== i),
                    )
                  }
                />
              )}
              <span className="cm-flex">{o}</span>
              {p.results && <b>{marks} 票</b>}
            </label>
          )
        })}
      </div>
      {p.results ? (
        <div className="cm-caption">
          {p.results.total} 人投票{p.multi ? '，每项占比按参与人数计算' : ''}
          {p.results.voters && (
            <details>
              <summary>实名明细，仅工会可见</summary>
              {p.results.voters.map((v, i) => (
                <p key={i}>
                  {v.name}　{v.choices.map((c) => p.options[c]).join('、')}
                </p>
              ))}
            </details>
          )}
        </div>
      ) : (
        <p className="cm-caption">
          {p.closed ? '本次结果不在你的可见范围内。' : '截止后可看结果（' + p.visibility + '，工会可查）。'}
          {canVote && '提交后不能修改。'}
        </p>
      )}
      {p.named && canVote && (
        <label className="cm-inline">
          <input type="checkbox" checked={confirm} onChange={(ev) => setConfirm(ev.target.checked)} />
          同意工会查看我的姓名和所选项
        </label>
      )}
      <div className="cm-actions">
        {p.note && <button onClick={() => jump('心愿', p.note!)}>回到心愿</button>}
        {e && (
          <button className="btn" onClick={() => jump('活动', e.id)}>
            查看活动
            <ArrowRight size={16} />
          </button>
        )}
        {canVote && (
          <button
            className="btn primary"
            disabled={busy || !choices.length || (p.named && !confirm)}
            onClick={() => run('vote', { id: p.id, choices, confirm }, '已收到选票')}
          >
            {p.named ? '实名' : '匿名'}投票
          </button>
        )}
        {manager && !p.closed && (
          <button className="btn" onClick={() => open({ name: '提前截止', p })}>
            提前截止
          </button>
        )}
        {manager && !e && !!p.results?.total && (
          <button className="btn primary" onClick={() => open({ name: '新建活动', p })}>
            转为活动草稿
          </button>
        )}
      </div>
    </article>
  )
}

function EventCard({ e, view }: { e: Activity; view: View }) {
  const { manager, data, busy, jump, open, run } = view
  const p = data.polls.find((p) => p.id === e.poll)
  const full = e.seats <= e.signed
  const active = e.stage === '报名中'
  const actions: Record<string, Extract<Editor, { e: Activity }>['name'][]> = {
    草稿: ['编辑草稿', '提交审核'],
    待审核: ['审核活动'],
    报名中: ['取消活动', '变更活动', '开放签到'],
    签到中: ['结束活动'],
    已结束: ['发布复盘'],
  }
  const ops = actions[e.stage] || []
  const stats = e.feedback
  return (
    <article className="cm-card panel" id={'cm-' + e.id} tabIndex={-1}>
      <header className="cm-row">
        <span className={'cm-state ' + (active || e.stage === '签到中' ? '' : 'cm-dim')}>{e.stage}</span>
        <small>{e.dept}</small>
        <span className="cm-flex" />
        {e.mine && (
          <b>{e.mine === '候补中' ? (active ? '候补第 ' + e.position + ' 位' : '未递补') : e.mine}</b>
        )}
      </header>
      <h2>{e.title}</h2>
      <div className="cm-facts">
        <p>
          <CalendarDays size={17} />
          {localTime(e.starts)} 开始，约 {e.minutes} 分钟
        </p>
        <p>
          <MapPin size={17} />
          {e.place}
        </p>
        {e.stage !== '已取消' && (
          <p>
            <UsersRound size={17} />
            已报名 {e.signed} / {e.seats}
            {!!e.waiting && '　候补 ' + e.waiting + ' 人'}
          </p>
        )}
      </div>
      <p className="cm-copy">{e.body}</p>
      {active && <progress aria-label="已报名比例" value={e.signed} max={e.seats} />}
      {!manager && active && !e.mine && (
        <p className="cm-caption">报名将关联你的账号以便签到和通知。名额满后按顺序递补，开放签到前可取消。</p>
      )}
      {e.code && (
        <div className="cm-code">
          现场签到码 <strong>{e.code}</strong>
        </div>
      )}
      {manager && stats && ['已结束', '已复盘'].includes(e.stage) && (
        <section className="cm-stats">
          <b>
            签到 {e.attended} 人　反馈 {stats.total} 份
          </b>
          {stats.mean === null ? (
            <p>反馈满 5 份后显示评分和匿名建议。</p>
          ) : (
            <>
              <p>平均满意度 {stats.mean.toFixed(1)} / 5</p>
              {!!stats.notes.length && (
                <details>
                  <summary>查看匿名建议</summary>
                  {stats.notes.map((v, i) => (
                    <p key={i}>{v}</p>
                  ))}
                </details>
              )}
            </>
          )}
        </section>
      )}
      {e.summary && (
        <div className="cm-answer">
          <b>活动复盘</b>
          {e.summary}
        </div>
      )}
      {e.responded && (
        <p className="cm-meta">
          <Check size={16} />
          已匿名反馈
        </p>
      )}
      {!manager && e.stage === '签到中' && e.mine === '已报名' && (
        <p className="cm-caption">请向现场工作人员获取一次活动通用的签到码。</p>
      )}
      <div className="cm-actions">
        {p?.note && <button onClick={() => jump('心愿', p.note!)}>回到心愿</button>}
        {p && <button onClick={() => jump('投票', p.id)}>查看投票</button>}
        {manager ? (
          ops.map((name, i) => (
            <button
              key={name}
              className={i === ops.length - 1 ? 'btn primary' : name === '取消活动' ? 'cm-error' : 'btn'}
              onClick={() => open({ name, e })}
            >
              {name}
            </button>
          ))
        ) : (
          <>
            {active &&
              (e.mine ? (
                <button className="btn" onClick={() => open({ name: '取消报名', e })}>
                  取消报名
                </button>
              ) : (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => run('signup', { id: e.id }, '')}
                >
                  {full ? '加入候补' : '报名参加'}
                </button>
              ))}
            {e.stage === '签到中' && e.mine === '已报名' && (
              <button className="btn primary" onClick={() => open({ name: '签到', e })}>
                现场签到
              </button>
            )}
            {e.stage === '已结束' && e.mine === '已签到' && !e.responded && (
              <button className="btn primary" onClick={() => open({ name: '满意度反馈', e })}>
                满意度反馈
              </button>
            )}
          </>
        )}
      </div>
    </article>
  )
}

function FlagList({ data, open, search }: { data: CommunityData; open: Open; search: string }) {
  const [picked, setPicked] = useState<string[]>([])
  const flags = data.flags.filter((f) => (f.body + f.reason).includes(search))
  const ids = flags.map((f) => f.id).filter((id) => picked.includes(id))
  return (
    <section className="cm-feed panel">
      {!flags.length ? (
        <p>当前没有待处理的举报。</p>
      ) : (
        <>
          <div className="cm-row">
            <button
              onClick={() =>
                setPicked(
                  ids.length === Math.min(100, flags.length) ? [] : flags.slice(0, 100).map((f) => f.id),
                )
              }
            >
              选择本页（{ids.length}）
            </button>
            <span className="cm-flex" />
            {(['保留', '移除'] as const).map((action) => (
              <button
                key={action}
                className={'btn ' + (action === '移除' ? 'danger' : '')}
                disabled={!ids.length}
                onClick={() => open({ name: '处置举报', ids, action })}
              >
                {action}内容
              </button>
            ))}
          </div>
          {flags.map((f) => (
            <label className="cm-flag" key={f.id}>
              <input
                type="checkbox"
                checked={ids.includes(f.id)}
                onChange={(ev) =>
                  setPicked(ev.target.checked ? [...ids, f.id] : ids.filter((id) => id !== f.id))
                }
              />
              <span>
                <small>
                  {f.parent ? '留言' : '心愿'} · {f.reason}
                </small>
                <br />
                {f.body}
              </span>
            </label>
          ))}
        </>
      )}
    </section>
  )
}

export default function Community({ user, route, go, toast }: PageProps) {
  const manager = user.role === 'union'
  const isWall = route === 'community'
  const [tab, setTab] = useState<Tab>(() => link?.tab ?? (isWall ? '心愿' : '活动'))
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [data, setData] = useState<CommunityData | null>(null)
  const [busy, setBusy] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [error, setError] = useState('')
  const [destination, setDestination] = useState<string | undefined>(link?.id)
  const serial = useRef(0)
  const lock = useRef(false)
  const refresh = async () => {
    const token = ++serial.current
    try {
      const fresh = await api<CommunityData>('/community/list')
      if (token === serial.current) setData(fresh)
    } catch (err) {
      if (token === serial.current) setError((err as Error).message)
    }
  }
  useEffect(() => {
    link = undefined
    void refresh()
    return () => {
      serial.current++
    }
  }, [])
  useEffect(() => {
    if (busy || editor || !data) return
    const sync = () => {
      if (!document.hidden && !lock.current) void refresh()
    }
    window.addEventListener('focus', sync)
    const timer = setInterval(sync, 20000)
    return () => {
      window.removeEventListener('focus', sync)
      clearInterval(timer)
    }
  }, [busy, editor, !!data])
  useEffect(() => {
    if (!destination || !data || editor) return
    const node = document.getElementById('cm-' + destination)
    if (node) {
      node.focus({ preventScroll: true })
      const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
      if (!node.previousElementSibling) window.scrollTo({ top: 0, behavior })
      else node.scrollIntoView({ block: 'center', behavior })
      node.classList.add('cm-highlight')
      setTimeout(() => node.classList.remove('cm-highlight'), 1800)
    } else toast('内容已更新，请刷新后查看')
    setDestination(undefined)
  }, [destination, data, editor])
  const jump: Jump = (next, id) => {
    const wall = next === '心愿' || next === '举报'
    if (isWall !== wall) {
      link = { tab: next, id }
      go(wall ? 'community' : 'events')
      return
    }
    setTab(next)
    setDestination(id)
    setSearch('')
    setFilter('')
  }
  const close = () => {
    setEditor(null)
    setError('')
  }
  const open: Open = (m) => {
    setError('')
    setEditor(m)
  }
  const run: Run = async (path, body, msg, next) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const result = await api('/community/' + path, body)
      close()
      if (msg || result.status) toast(msg || result.status)
      await refresh()
      if (path === 'note' && !body.parent) jump('心愿', result.id)
      else next?.(result)
      return true
    } catch (err) {
      const reason = (err as Error).message
      setError(reason)
      if (!editor) {
        toast(reason)
        void refresh()
      }
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  if (!data)
    return (
      <section className="panel" role="status">
        {error || '正在取回社区动态…'}
        {error && (
          <button
            className="btn"
            onClick={() => {
              setError('')
              void refresh()
            }}
          >
            重新加载
          </button>
        )}
      </section>
    )
  const options =
    tab === '心愿'
      ? [...(manager ? [] : ['我发布的']), ...data.progress]
      : tab === '活动'
        ? [...(manager ? ['草稿', '待审核'] : ['我参与的']), '报名中', '签到中', '已结束', '已复盘', '已取消']
        : tab === '投票'
          ? ['进行中', '已截止', ...(manager ? [] : ['我投过的'])]
          : []
  const query = search.trim()
  const wishes = data.wishes.filter(
    (w) =>
      (!filter || filter === w.state || (filter === '我发布的' && w.mine)) &&
      (w.body + w.reply).includes(query),
  )
  const polls = data.polls.filter(
    (p) =>
      (!filter || filter === (p.closed ? '已截止' : '进行中') || (filter === '我投过的' && p.voted)) &&
      (p.title + p.options.join(' ')).includes(query),
  )
  const events = data.events.filter(
    (e) =>
      (!filter || filter === e.stage || (filter === '我参与的' && e.mine)) &&
      (e.title + e.place + e.body).includes(query),
  )
  const view = { data, run, manager, jump, open, busy }
  const poll = data.polls.find((p) => !p.closed)
  const event = data.events.find((e) => e.stage === '报名中')
  const empty = (
    <div className="cm-empty">
      <h3>{filter || query ? '没有匹配的内容' : '还没有' + tab}</h3>
      <p className="muted">
        {query || filter
          ? '可清空筛选后查看全部。'
          : tab === '心愿'
            ? '想让工作中哪件小事变得更好？'
            : manager
              ? '从心愿中找个大家关心的议题，也可以直接创建。'
              : '有新安排时会在这里显示。'}
      </p>
      {(filter || query) && (
        <button className="btn" onClick={() => jump(tab)}>
          清空筛选
        </button>
      )}
    </div>
  )
  const action: Editor | null = manager
    ? isWall || tab === '投票'
      ? { name: '发起投票' }
      : { name: '新建活动' }
    : isWall
      ? { name: '匿名许愿' }
      : null
  const tabs: Tab[] = isWall ? (manager ? ['心愿', '举报'] : []) : ['活动', '投票']
  return (
    <div className="community">
      <header className="cm-top">
        <div>
          <h1>{isWall ? '心愿墙' : '关爱活动'}</h1>
          <p>
            {isWall
              ? manager
                ? '回应同事，跟进办理进度。'
                : '为你认同的心愿点个赞。'
              : manager
                ? '从票选到复盘，跟进每场活动。'
                : '选出感兴趣的主题，给自己留一点时间。'}
          </p>
        </div>
        {action && (
          <button className="btn primary" onClick={() => open(action)}>
            {manager ? <Plus size={17} /> : <PencilLine size={17} />}
            {action.name}
          </button>
        )}
      </header>
      <div className="cm-toolbar">
        {!!tabs.length && (
          <div className="cm-toggle">
            {tabs.map((t) => (
              <button key={t} aria-pressed={t === tab} onClick={() => jump(t)}>
                {t}
                {t === '举报' && !!data.flags.length && <span>{data.flags.length}</span>}
                {t === '投票' && !!poll && <i />}
              </button>
            ))}
          </div>
        )}
        <label className="cm-search">
          <Search size={16} />
          <input
            type="search"
            value={search}
            onChange={(ev) => setSearch(ev.target.value)}
            aria-label="搜索"
            placeholder={'搜索' + tab}
          />
        </label>
        {!!options.length && (
          <select aria-label="筛选" value={filter} onChange={(ev) => setFilter(ev.target.value)}>
            <option value="">全部{tab}</option>
            {options.map((x) => (
              <option value={x} key={x}>
                {x}
              </option>
            ))}
          </select>
        )}
        <button
          aria-label="刷新"
          title="刷新"
          disabled={busy}
          className="cm-icon"
          onClick={() => {
            setError('')
            void refresh()
          }}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {error && !editor && (
        <p className="cm-error" role="alert">
          {error}
        </p>
      )}
      {isWall ? (
        <div className="cm-wall">
          {tab === '心愿' ? (
            <section className="cm-feed panel">
              {wishes.length ? wishes.map((w) => <WallPost key={w.id} w={w} view={view} />) : empty}
            </section>
          ) : (
            <FlagList data={data} open={open} search={query} />
          )}
          <aside>
            {manager ? (
              <div className="panel cm-work">
                <h3>
                  <ListChecks size={19} />
                  办理清单
                </h3>
                <button
                  onClick={() => {
                    jump('心愿')
                    setFilter('待回应')
                  }}
                >
                  待回应心愿<b>{data.wishes.filter((w) => w.state === '待回应').length}</b>
                  <ChevronRight size={15} />
                </button>
                <button onClick={() => jump('举报')}>
                  待处理举报<b>{data.flags.length}</b>
                  <ChevronRight size={15} />
                </button>
                <button onClick={() => jump('活动')}>
                  待审核活动<b>{data.events.filter((e) => e.stage === '待审核').length}</b>
                  <ChevronRight size={15} />
                </button>
              </div>
            ) : (
              <div className="cm-quiet">
                <PaperBoat />
                <h3>
                  <ShieldCheck size={19} />
                  匿名发布
                </h3>
                <p>同事和工会看不到你的姓名。心愿和留言全公司可读，请不要写入个人或客户信息。</p>
                <button onClick={() => setFilter(filter === '我发布的' ? '' : '我发布的')}>
                  {filter === '我发布的' ? '查看全部' : '我的心愿'}
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
            {(poll || event) && (
              <section className="panel cm-links">
                <h3>
                  <Sparkles size={18} />
                  从心愿到行动
                </h3>
                {poll && (
                  <button onClick={() => jump('投票', poll.id)}>
                    <small>正在投票</small>
                    <span>
                      {poll.title}
                      <ArrowRight size={16} />
                    </span>
                  </button>
                )}
                {event && (
                  <button onClick={() => jump('活动', event.id)}>
                    <small>开放报名</small>
                    <span>
                      {event.title}
                      <ArrowRight size={16} />
                    </span>
                  </button>
                )}
              </section>
            )}
          </aside>
        </div>
      ) : (
        <section className="cm-grid">
          {tab === '投票'
            ? polls.length
              ? polls.map((p) => <Ballot key={p.id} p={p} view={view} />)
              : empty
            : events.length
              ? events.map((e) => <EventCard key={e.id} e={e} view={view} />)
              : empty}
        </section>
      )}
      {editor && (
        <CommunityEditor
          editor={editor}
          data={data}
          busy={busy}
          error={error}
          run={run}
          close={close}
          jump={jump}
        />
      )}
    </div>
  )
}
