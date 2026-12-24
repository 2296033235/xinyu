import { online, entry, isStaff, basePath, revokeAI } from './cloud'
import React, { Suspense, lazy, useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bell,
  Headphones,
  House,
  MessagesSquare,
  CalendarDays,
  UserRound,
  HeartHandshake,
  LogOut,
  X,
  ClipboardList,
  BookOpen,
  ChevronDown,
  Phone,
  ArrowLeft,
  MailCheck,
  ArrowUpRight,
  LayoutDashboard,
} from 'lucide-react'
import { api, setToken, localTime, type User, type PageProps } from './shared'
import Home from './Home'
import './style.css'

const Chat = lazy(() => import('./Chat')),
  Survey = lazy(() => import('./Survey')),
  Sand = lazy(() => import('./Sand')),
  Relax = lazy(() => import('./Relax')),
  Community = lazy(() => import('./Community')),
  Studio = lazy(() => import('./Studio'))
const pages: Record<string, React.ComponentType<PageProps>> = {
  home: Home,
  chat: Chat,
  sand: Sand,
  relax: Relax,
  survey: Survey,
  care: Survey,
  community: Community,
  events: Community,
  learn: Studio,
  studio: Studio,
  calendar: Studio,
  overview: Studio,
  mine: Home,
}
const nav: Record<string, [string, string, typeof House][]> = {
  employee: [
    ['home', '首页', House],
    ['chat', 'AI 倾诉', MessagesSquare],
    ['community', '心愿墙', HeartHandshake],
    ['events', '关爱活动', CalendarDays],
    ['mine', '我的', UserRound],
  ],
  union: [
    ['overview', '概览', LayoutDashboard],
    ['survey', '问卷与报告', ClipboardList],
    ['community', '心愿墙', HeartHandshake],
    ['events', '投票与活动', CalendarDays],
    ['studio', '内容工坊', BookOpen],
    ['calendar', '关爱日历', CalendarDays],
  ],
  care: [['care', '关爱工作台', HeartHandshake]],
  leader: [['survey', '部门报告与改善', ClipboardList]],
}
const tabs = !online && 'BroadcastChannel' in window ? new BroadcastChannel('xy-auth') : null
const admin = isStaff
const demos = [
  ['e01', '员工 · 林夏'],
  ['u01', '工会 · 沈禾'],
  ['c01', '专员 · 顾安'],
  ['l01', '单位正职 · 徐岚'],
  ['e02', '同部门 · 景明'],
  ['e13', '网络维护部 · 林夏2'],
  ['u02', '复核 · 张云'],
]
type Session = { user: User | null; csrf?: string; demo: boolean }
const brand = (
  <span className="brand">
    <img src={basePath + 'mark.svg'} alt="" width="42" height="42" />
    心屿
  </span>
)
function Login({ demo, onLogin }: { demo: boolean; onLogin: (account: string, password: string) => void }) {
  const [id, setId] = useState(''),
    [password, setPassword] = useState('')
  return (
    <main className="login-screen">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onLogin(id, password)
        }}
        className="login-box panel stack"
      >
        {brand}
        <h1>欢迎回到心屿</h1>
        <p className="muted">郑州联通 · 员工心理关爱平台</p>
        <label>
          账号
          <input autoComplete="username" value={id} required onChange={(e) => setId(e.target.value)} />
        </label>
        <label>
          密码
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            required
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button className="btn primary">登录</button>
        {demo && (
          <>
            <small>隔离演示 · 仅填写虚构信息</small>
            <div className="row">
              {demos.slice(0, 4).map(([id, name]) => (
                <button className="btn" type="button" key={id} onClick={() => onLogin(id, 'Island!2026')}>
                  {name}
                </button>
              ))}
            </div>
          </>
        )}
      </form>
    </main>
  )
}
function Sheet({
  title,
  children,
  onClose,
}: {
  title: string
  children: React.ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      onCancel={onClose}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="stack">
        <div className="spread">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
class Boundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="panel stack">
        <h2>页面未能加载</h2>
        <button className="btn" onClick={() => location.reload()}>
          重新载入
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
function App() {
  const [session, setSession] = useState<Session>(),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [sheet, setSheet] = useState(''),
    [items, setItems] = useState<any[]>([])
  const [hash, setHash] = useState(location.hash.slice(1)),
    timer = useRef<number>(0)
  function toast(msg: string) {
    setNotice(msg)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNotice(''), 3600)
  }
  function accept(s: Session) {
    setToken(s.csrf || '')
    setSession(s)
    setSheet('')
    setItems([])
  }
  async function login(id: string, password: string, initial = false) {
    try {
      const s = await api('/login', { id, password })
      tabs?.postMessage('changed')
      accept(s)
      sessionStorage.removeItem('xy.out')
      if (!initial) {
        history.replaceState(null, '', entry(s.user.role !== 'employee'))
        setHash('')
      }
    } catch (e: any) {
      if (initial && online) setError('演示会话初始化失败，请重试。')
      else toast(e.message)
    }
  }
  useEffect(() => {
    api('/session')
      .then(async (s) => {
        const different = !!s.user && (s.user.role === 'employee') === admin
        if (s.demo && (!s.user || different) && !sessionStorage.getItem('xy.out')) {
          if (!online) accept({ ...s, user: null })
          await login(admin ? 'u01' : 'e01', 'Island!2026', true)
        } else accept(s)
      })
      .catch(() =>
        setError(online ? '无法连接在线演示服务，请检查网络后重试。' : '暂时连接不到心屿。请检查本机服务。'),
      )
    const change = () => {
      setHash(location.hash.slice(1))
      setSheet('')
      window.scrollTo(0, 0)
    }
    const expire = () => {
      sessionStorage.setItem('xy.out', '1')
      setSession((s) => (s ? { ...s, user: null } : s))
      setSheet('')
    }
    if (tabs) tabs.onmessage = expire
    window.addEventListener('hashchange', change)
    window.addEventListener('expired', expire)
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('expired', expire)
    }
  }, [])
  const user = session?.user
  async function refresh() {
    const r = await api('/inbox')
    setItems(r.items)
  }
  useEffect(() => {
    if (!user) return
    let live = true
    const load = () =>
      !document.hidden &&
      api('/inbox')
        .then((r) => {
          if (live) setItems(r.items)
        })
        .catch(() => {})
    load()
    const t = setInterval(load, 20000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [user])
  const message = notice && (
    <div className="xy-toast" role="status">
      {notice}
    </div>
  )
  if (error)
    return (
      <div className="centered stack">
        <h2>{error}</h2>
        <button className="btn" onClick={() => location.reload()}>
          重试
        </button>
      </div>
    )
  if (!session)
    return (
      <div className="centered stack">
        {brand}
        {online && <small>正在准备独立的演示空间…</small>}
      </div>
    )
  if (!user)
    return (
      <>
        <Login demo={session.demo} onLogin={login} />
        {message}
      </>
    )
  const personal = user.role === 'employee',
    links = nav[user.role],
    first = links[0][0],
    route = hash || first
  const allowed =
    links.some(([key]) => key === route) ||
    (personal && ['care', 'survey', 'learn', 'relax', 'sand'].includes(route))
  const Page = pages[route],
    unread = items.some((i) => !i.seen)
  function go(r: string) {
    setSheet('')
    location.hash = r
  }
  const close = () => setSheet('')
  return (
    <div className={personal ? 'employee-shell' : 'work-shell'}>
      {online && (
        <div className="demo-bar">
          <div>
            <span>在线演示 · 仅填写虚构信息</span>
            <a href={entry(personal)} target="_blank" rel="noopener noreferrer">
              {personal ? '打开管理端' : '打开员工端'} <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      )}
      <header className="xy-header">
        <div className="bar">
          <button aria-label="心屿首页" onClick={() => go(first)}>
            {brand}
          </button>
          <nav aria-label="主导航">
            {links.map(([key, label, I]) => (
              <a key={key} href={'#' + key} aria-current={route === key ? 'page' : undefined}>
                <I size={20} />
                <span className="nav-full">{label}</span>
                <span className="nav-short">
                  {user.role === 'union'
                    ? (
                        {
                          overview: '概览',
                          survey: '问卷',
                          community: '心愿',
                          events: '活动',
                          studio: '内容',
                          calendar: '日历',
                        } as Record<string, string>
                      )[key]
                    : label}
                </span>
              </a>
            ))}
          </nav>
          <div className="header-tools">
            {personal && (
              <button className="support" onClick={() => setSheet('help')}>
                <Headphones size={17} />
                专业帮助
              </button>
            )}
            <button
              className="bell icon"
              aria-label={unread ? '有新消息' : '消息中心'}
              onClick={() => {
                setSheet('inbox')
                refresh().catch((e) => toast(e.message))
              }}
            >
              <Bell size={20} />
              {unread && <i />}
            </button>
            <button className="account" aria-label="账号与身份" onClick={() => setSheet('account')}>
              <span>{user.name.slice(0, 1)}</span>
              <ChevronDown size={15} />
            </button>
          </div>
        </div>
      </header>
      <main className="xy-main" key={user.id + route}>
        {personal && !links.some((l) => l[0] === route) && (
          <button className="back" onClick={() => go('home')}>
            <ArrowLeft size={16} />
            返回首页
          </button>
        )}
        <Boundary>
          <Suspense
            fallback={
              <div className="centered" role="status">
                正在准备…
              </div>
            }
          >
            {allowed && Page ? (
              <Page user={user} route={route} go={go} toast={toast} />
            ) : (
              <div className="panel stack">
                <h2>此页面不适用于当前账号</h2>
                <button className="btn" onClick={() => go(first)}>
                  返回
                </button>
              </div>
            )}
          </Suspense>
        </Boundary>
        <footer className="xy-footer">
          <span>
            {online ? '虚构案例 · 24 小时演示空间' : '郑州联通'} · {personal ? '员工心理关爱平台' : user.job}
          </span>
          {session.demo && (
            <button onClick={() => setSheet('account')}>隔离演示 · 仅用虚构信息 · 切换身份</button>
          )}
        </footer>
      </main>
      {sheet === 'help' && (
        <Sheet title="专业帮助" onClose={close}>
          <h3>需要紧急帮助</h3>
          <p>
            如果已受伤、服药过量或可能马上伤害自己或他人，请立即拨打医疗急救电话，或请人陪同前往最近的急诊。请尽量远离危险地点和物品，联系可信任的人陪在身边。
          </p>
          <a className="btn primary" href="tel:120">
            <Phone size={17} />
            拨打 120 医疗急救
          </a>
          <h3>想和关爱专员约个时间</h3>
          <p>自行选择接收人和分享内容。预约没有实时值守，紧急情况请直接联系急救。</p>
          <button className="btn" onClick={() => go('care')}>
            查看授权与预约 <ArrowUpRight size={16} />
          </button>
        </Sheet>
      )}
      {sheet === 'account' && (
        <Sheet title="账号与身份" onClose={close}>
          <h3>
            {user.name} · {user.job}
          </h3>
          <p>
            {user.dept}　{user.id}
          </p>
          {session.demo && (
            <>
              <p className="muted">
                {online
                  ? '这是虚构演示环境，数据按浏览器隔离，最多保留 24 小时。同一浏览器中的员工端、管理端共享演示空间。云端 AI 仅在确认后处理示例。切勿提交真实信息。'
                  : '隔离演示环境中，切换身份会结束当前登录。双端联动请使用两个独立浏览器会话。'}
              </p>
              {online && (
                <button
                  className="btn"
                  onClick={() => {
                    revokeAI()
                    close()
                    toast('下次使用云端 AI 将重新询问')
                  }}
                >
                  撤回云端 AI 使用确认
                </button>
              )}
              <div className="row">
                {demos
                  .filter(([id]) => user.id !== id)
                  .map(([id, label]) => (
                    <button className="btn" key={id} onClick={() => login(id, 'Island!2026')}>
                      {label}
                    </button>
                  ))}
              </div>
            </>
          )}
          <button
            className="btn"
            onClick={async () => {
              try {
                await api('/logout', {})
                tabs?.postMessage('changed')
                sessionStorage.setItem('xy.out', '1')
                accept({ ...session, user: null })
              } catch (e: any) {
                toast(e.message)
              }
            }}
          >
            <LogOut size={16} />
            退出登录
          </button>
        </Sheet>
      )}
      {sheet === 'inbox' && (
        <Sheet title="消息中心" onClose={close}>
          {!items.length && <p>暂时没有消息。收到邀请或办理更新时，会在这里提醒你。</p>}
          {unread && (
            <button
              className="btn"
              onClick={() =>
                api('/inbox/seen', { id: 0 })
                  .then(refresh)
                  .catch((e) => toast(e.message))
              }
            >
              <MailCheck size={16} />
              全部标为已读
            </button>
          )}
          {items.map((i) => (
            <button
              className="inbox-row"
              key={i.id}
              onClick={() =>
                api('/inbox/seen', { id: i.id })
                  .then(() => {
                    go(i.route)
                    return refresh()
                  })
                  .catch((e) => toast(e.message))
              }
            >
              <b>
                {!i.seen && '● '}
                {i.title}
              </b>
              <p>{i.body}</p>
              <small>{localTime(i.time)}</small>
            </button>
          ))}
        </Sheet>
      )}
      {message}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
