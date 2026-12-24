import { online } from './cloud'
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Brain, Check, LockKeyhole, MinusCircle, Pencil, Square, Trash2, X } from 'lucide-react'
import { api, type PageProps } from './shared'
import './wellbeing.css'
type Turn = { text: string; reply: string; mode: string; urgent?: boolean; lookup?: boolean }
type Memory = { content: string; id: string }
const intents = [
  ['listen', '先听我说'],
  ['plan', '帮我想办法'],
  ['free', '自由聊聊'],
]
export default function Chat({ go, toast }: PageProps) {
  const [turns, setTurns] = useState<Turn[]>([]),
    [memory, setMemory] = useState<Memory[]>([]),
    [mode, setMode] = useState('listen'),
    [text, setText] = useState(''),
    [temp, setTemp] = useState(online),
    [waiting, setWaiting] = useState(''),
    [error, setError] = useState(''),
    [hide, setHide] = useState(false),
    [show, setShow] = useState(false),
    [edit, setEdit] = useState({ id: '', content: '' }),
    [confirm, setConfirm] = useState(false)
  const loadVersion = useRef(0),
    request = useRef<AbortController | null>(null),
    log = useRef<HTMLDivElement>(null)
  function load() {
    const version = ++loadVersion.current
    api('/chat')
      .then((r) => {
        if (loadVersion.current !== version) return
        setTurns(r.turns)
        setMemory(r.memory)
      })
      .catch((e) => setError(e.message))
  }
  useEffect(() => {
    if (!online) load()
    return () => request.current?.abort()
  }, [])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [turns, waiting, error])
  function stop() {
    request.current?.abort()
    request.current = null
    setWaiting('')
    setText(waiting)
  }
  async function send() {
    if (request.current || !text.trim()) return
    const ctl = new AbortController()
    request.current = ctl
    loadVersion.current++
    const value = text.trim()
    setText('')
    setError('')
    setWaiting(value)
    try {
      const result = await api(
        '/chat/send',
        { mode, text: value, temporary: temp, prior: temp ? turns.slice(-4) : undefined },
        ctl.signal,
      )
      if (!ctl.signal.aborted) setTurns((t) => [...t, result])
    } catch (e: any) {
      if (!ctl.signal.aborted) {
        setText(value)
        setError(e.message)
      }
    } finally {
      if (request.current === ctl) {
        request.current = null
        setWaiting('')
      }
    }
  }
  async function update(body: any) {
    try {
      const r = await api('/chat/memory', body)
      setMemory(r.memory)
      setTurns((t) => t.filter((x) => !x.lookup))
      setEdit({ id: '', content: '' })
      toast(body.remove ? '已遗忘' : '记忆已更新')
    } catch (e: any) {
      toast(e.message)
    }
  }
  async function clear() {
    try {
      if (!temp) await api('/chat/clear', {})
      setTurns([])
      setError('')
      setText('')
      setConfirm(false)
      setHide(false)
      toast('对话已清除')
    } catch (e: any) {
      toast(e.message)
    }
  }
  const urgent = turns.at(-1)?.urgent
  return (
    <div className="chat-layout">
      <section className="chat-room">
        <div className="spread chat-head">
          <h1>AI 倾诉</h1>
          <div className="row">
            <button
              className="quiet-link"
              disabled={!!waiting}
              onClick={() => {
                loadVersion.current++
                setTemp(!temp)
                setTurns([])
                setText('')
                setError('')
                setShow(false)
                if (temp) load()
              }}
            >
              <LockKeyhole size={15} />
              {temp ? '退出临时对话' : '临时对话'}
            </button>
            <button className="quiet-link" disabled={!!waiting || temp} onClick={() => setShow(!show)}>
              <Brain size={16} />
              记忆 {memory.length}
            </button>
            <button
              className="icon"
              aria-label="结束并清空对话"
              disabled={!!waiting}
              onClick={() => setConfirm(true)}
            >
              <Trash2 size={17} />
            </button>
          </div>
        </div>
        {confirm && (
          <div className="row chat-confirm">
            清空本次对话？单独保存的记忆会保留。
            <button className="btn danger" onClick={clear}>
              确认清空
            </button>
            <button className="btn" onClick={() => setConfirm(false)}>
              取消
            </button>
          </div>
        )}
        {show ? (
          <div className="memory stack">
            <div className="spread">
              <h2>由你决定记住什么</h2>
              <button aria-label="返回倾诉" className="icon" onClick={() => setShow(false)}>
                <X />
              </button>
            </div>
            <p className="muted">
              仅将你在这里保存的内容带入新对话。删除后，原有聊天文字仍在本次上下文中，清空对话即可移除。
            </p>
            {memory.map((m) => (
              <div className="spread" key={m.id}>
                <p>{m.content}</p>
                <div className="row">
                  <button className="icon" aria-label="更正" onClick={() => setEdit(m)}>
                    <Pencil size={16} />
                  </button>
                  <button className="btn" onClick={() => update({ id: m.id, remove: true })}>
                    遗忘
                  </button>
                </div>
              </div>
            ))}
            <textarea
              maxLength={150}
              rows={3}
              value={edit.content}
              onChange={(e) => setEdit({ ...edit, content: e.target.value })}
              placeholder="例如，我喜欢先把事情讲完，再一起讨论"
            />
            <button className="btn primary" disabled={!edit.content.trim()} onClick={() => update(edit)}>
              <Check size={16} />
              {edit.id ? '保存更正' : '添加一条记忆'}
            </button>
          </div>
        ) : (
          <>
            <div className="chat-log" ref={log} aria-live="polite">
              {!turns.length && !waiting && (
                <div className="chat-welcome">
                  <div className="mini-island" />
                  <h2>我在听，慢慢说。</h2>
                  {online && (
                    <button
                      className="btn demo-fill"
                      onClick={() =>
                        setText(
                          mode === 'plan'
                            ? '想请班长陪我听听今晚十点那通电话，怎么开口比较好？'
                            : '夜班最后一通电话，客户说要投诉我。我明明已经尽力了，还是有点委屈。',
                        )
                      }
                    >
                      填入一条虚构示例
                    </button>
                  )}
                  <p>
                    {temp
                      ? '临时对话不写入历史，也不会读取记忆。'
                      : '可以从刚才发生的事说起，也可以只说一种感受。'}
                  </p>
                </div>
              )}
              {turns.map((t, i) => (
                <div key={i} className="turn">
                  <p className="mine-msg">{t.text}</p>
                  <div className={t.urgent ? 'reply urgent' : 'reply'}>
                    <small>
                      {t.urgent ? '即时安全提示' : t.lookup ? '本人记忆检索 · 不保存本次查询' : '心屿 AI'}
                    </small>
                    <p>{t.reply}</p>
                    {t.urgent && (
                      <a className="btn primary" href="tel:120">
                        拨打 120 医疗急救
                      </a>
                    )}
                  </div>
                </div>
              ))}
              {waiting && (
                <>
                  <p className="mine-msg">{waiting}</p>
                  <span className="thinking">正在倾听…</span>
                </>
              )}
              {error && (
                <div role="alert" className="reply urgent">
                  <p>{error}</p>
                  <button className="btn" onClick={send}>
                    重试
                  </button>{' '}
                  <button className="btn" onClick={() => go('relax')}>
                    先做个练习
                  </button>
                </div>
              )}
            </div>
            <div className="composer">
              <div className="choice">
                {intents.map(([k, label]) => (
                  <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="write">
                <textarea
                  disabled={!!waiting}
                  aria-label="对我说"
                  rows={2}
                  maxLength={1200}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (!e.nativeEvent.isComposing && !e.shiftKey && e.key === 'Enter') {
                      e.preventDefault()
                      send()
                    }
                  }}
                  placeholder="把心里的话写在这里…"
                />
                <button
                  className="icon"
                  aria-label={waiting ? '停止回复' : '发送消息'}
                  disabled={!waiting && !text.trim()}
                  onClick={waiting ? stop : send}
                >
                  {waiting ? <Square size={16} fill="currentColor" /> : <ArrowUp size={21} />}
                </button>
              </div>
              <small>
                {temp
                  ? '临时模式 · 离开此页即清除'
                  : online
                    ? '演示对话 · 仅在本次空间保留'
                    : '仅本人可见 · 本机模型 · 保留最近 100 轮'}
                　AI 无法提供诊断或急救。
              </small>
            </div>
          </>
        )}
      </section>
      <aside className="stack">
        <section className="panel stack">
          <h3>此刻，按你的节奏来</h3>
          {online && <p className="demo-ai">使用 Cloudflare Workers AI，仅供虚构案例体验。默认临时对话。</p>}
          <p className="muted">可以随时打断我、纠正细节，或换个话题。不必说出真实姓名、号码和客户信息。</p>
          <button className="btn" onClick={() => go('home')}>
            结束对话，回到首页
          </button>
        </section>
        {!hide && !urgent && (
          <section className="panel stack">
            <h3>想换一种方式？</h3>
            {[
              ['sand', '去沙盘里摆一摆'],
              ['relax', '做个短练习'],
              ['learn', '看看岗位课'],
              ['care', '了解专业预约'],
            ].map(([k, t]) => (
              <button key={k} className="btn" onClick={() => go(k)}>
                {t}
              </button>
            ))}
            <button className="quiet-link" onClick={() => setHide(true)}>
              <MinusCircle size={15} />
              这次不需要推荐
            </button>
          </section>
        )}
      </aside>
    </div>
  )
}
