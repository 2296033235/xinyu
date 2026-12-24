import { useState, useEffect, useRef } from 'react'
import {
  ArrowRight,
  ChevronRight,
  LockKeyhole,
  MoveRight,
  AudioLines,
  Volume2,
  VolumeX,
  CalendarDays,
  HeartHandshake,
  NotebookPen,
  ShieldCheck,
  MessageCircle,
} from 'lucide-react'
import { api, localTime, type PageProps } from './shared'
const entries = [
  ['sand', '心理沙盘', '摆一座自己的小岛'],
  ['relax', '放松一下', '留一分钟给呼吸'],
  ['survey', '自我测评', '读懂最近的状态'],
  ['learn', '心灵课堂', '练习应对工作难题'],
]
export function ObjectArt({ index }: { index: number }) {
  return (
    <span
      aria-hidden
      className="object-art"
      style={{ backgroundPosition: (index % 2 ? 'right' : 'left') + ' ' + (index < 2 ? 'top' : 'bottom') }}
    />
  )
}
function Island({ go, user, toast }: PageProps) {
  const ref = useRef<HTMLDivElement>(null),
    sound = useRef<AudioContext | null>(null),
    [playing, setPlaying] = useState(false)
  useEffect(
    () => () => {
      void sound.current?.close()
    },
    [],
  )
  function waves() {
    if (sound.current) {
      void sound.current.close()
      sound.current = null
      setPlaying(false)
      return
    }
    try {
      const c = new AudioContext()
      sound.current = c
      const buffer = c.createBuffer(1, c.sampleRate * 9, c.sampleRate),
        a = buffer.getChannelData(0)
      for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1
      const src = c.createBufferSource(),
        filter = c.createBiquadFilter(),
        gain = c.createGain()
      src.buffer = buffer
      src.loop = true
      filter.type = 'lowpass'
      filter.frequency.value = 560
      gain.gain.value = 0
      gain.gain.linearRampToValueAtTime(0.15, c.currentTime + 1.1)
      const lfo = c.createOscillator(),
        mod = c.createGain()
      mod.gain.value = 0.065
      lfo.frequency.value = 0.1
      lfo.connect(mod).connect(gain.gain)
      src.connect(filter).connect(gain).connect(c.destination)
      src.start()
      lfo.start()
      setPlaying(true)
    } catch {
      toast('当前设备暂时不能播放海浪声')
    }
  }
  const h = new Date().getHours(),
    greeting = h < 5 ? '夜深了' : h < 11 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好'
  return (
    <section
      className="island"
      ref={ref}
      onPointerMove={(e) => {
        if (e.pointerType === 'touch') return
        const rect = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty(
          '--drift',
          ((e.clientX - rect.left) / rect.width - 0.5) * -10 + 'px',
        )
      }}
      onPointerLeave={() => ref.current?.style.setProperty('--drift', '0px')}
      onPointerDown={(e) => {
        const host = ref.current!,
          rect = host.getBoundingClientRect(),
          ripple = document.createElement('span')
        ripple.className = 'water-ring'
        ripple.style.left = e.clientX - rect.left + 'px'
        ripple.style.top = e.clientY - rect.top + 'px'
        host.appendChild(ripple)
        setTimeout(() => ripple.remove(), 1300)
      }}
    >
      <div className="island-image">
        <button className="light" aria-label="点亮灯塔，进入心理沙盘" onClick={() => go('sand')}></button>
      </div>
      <div className="hero-copy">
        <h1>
          {greeting}，{user.name}
        </h1>
        <p>不管今天过得怎样，都可以来这里说说。</p>
        <button className="talk" onClick={() => go('chat')}>
          <AudioLines size={22} />
          和我聊聊
          <ArrowRight size={18} />
        </button>
        <small>
          <LockKeyhole size={14} />
          私密对话，仅本人账号可见
        </small>
      </div>
      <button
        className="sound"
        onClick={waves}
        aria-pressed={playing}
        aria-label={playing ? '关闭海浪声' : '开启海浪声'}
      >
        {playing ? <Volume2 size={18} /> : <VolumeX size={18} />}
        <span>{playing ? '海浪声开' : '海浪声'}</span>
      </button>
    </section>
  )
}
export default function Home(p: PageProps) {
  const { user, route, go } = p,
    [info, setInfo] = useState<any>(),
    [mood, setMood] = useState<any[]>([]),
    [error, setError] = useState('')
  const mine = route === 'mine'
  function reload() {
    setError('')
    api('/overview')
      .then(setInfo)
      .catch((e) => setError(e.message))
    if (mine)
      api('/mood')
        .then((x) => setMood(x.items))
        .catch((e) => setError(e.message))
  }
  useEffect(reload, [mine])
  const recent = info?.recent,
    learning = info?.learning,
    upcoming = info?.calendar || []
  return (
    <div className="stack home">
      {!mine ? (
        <>
          <Island {...p} />
          <section>
            <div className="spread section-title">
              <h2>探索心屿</h2>
              <button className="quiet-link" onClick={() => go('mine')}>
                <NotebookPen size={16} />
                我的记录
                <ChevronRight size={15} />
              </button>
            </div>
            <div className="explore">
              {entries.map(([r, title, desc], i) => (
                <button onClick={() => go(r)} key={r} className={'entry entry-' + i}>
                  <span>
                    <strong>{title}</strong>
                    <small>{desc}</small>
                    <MoveRight size={21} />
                  </span>
                  <ObjectArt index={i} />
                </button>
              ))}
            </div>
          </section>
        </>
      ) : (
        <>
          <header className="stack">
            <h1>{user.name}的私人空间</h1>
            <p className="muted">
              {user.dept} · {user.job}
            </p>
          </header>
          <div className="row">
            {[
              [MessageCircle, 'chat', '对话与记忆'],
              [ShieldCheck, 'care', '授权与转介'],
              [NotebookPen, 'survey', '我的报告'],
              [HeartHandshake, 'community', '我的心愿'],
            ].map(([I, key, label]: any) => (
              <button key={key} className="btn" onClick={() => go(key)}>
                <I size={17} />
                {label}
              </button>
            ))}
          </div>
          <section className="panel stack">
            <h2>心情足迹</h2>
            <p className="muted">仅保留你在练习后亲自选择记录的心情，展示最近 30 次。</p>
            <div className="row">
              {mood.map((m) => (
                <span className="mood-chip" key={m.id}>
                  {m.content}　{localTime(m.at)}
                </span>
              ))}
              <button className="btn" onClick={() => go('relax')}>
                去练习
              </button>
            </div>
          </section>
        </>
      )}
      {error ? (
        <button className="btn" onClick={reload}>
          {error} · 重试
        </button>
      ) : !info ? (
        <p className="muted">正在读取个人进度…</p>
      ) : (
        <div className="home-bottom">
          <section>
            <h2>{recent || learning ? '接着上次' : '为你推荐'}</h2>
            <div className="panel">
              {recent && (
                <button className="resume" onClick={() => go('sand')}>
                  <ObjectArt index={0} />
                  <span>
                    <b>{recent.title}</b>
                    <small>沙盘作品 · {localTime(recent.updated)}</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              )}
              {(learning || !recent) && (
                <button className="resume" onClick={() => go('learn')}>
                  <ObjectArt index={3} />
                  <span>
                    <b>{learning?.title || '从一堂岗位课开始'}</b>
                    <small>{learning ? '继续学习' : user.job + ' · 心灵课堂'}</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              )}
            </div>
          </section>
          <section>
            <div className="spread">
              <h2>关爱日历</h2>
              <button className="quiet-link" onClick={() => go('events')}>
                全部活动
                <ChevronRight size={15} />
              </button>
            </div>
            <div className="panel">
              {upcoming.map((e: any) => (
                <button key={e.id} className="resume" onClick={() => go('events')}>
                  <span className="datebox">
                    {new Date(e.starts).getDate()}
                    <small>{new Date(e.starts).getMonth() + 1} 月</small>
                  </span>
                  <span>
                    <b>{e.title}</b>
                    <small>
                      {localTime(e.starts)} · {e.status} · {e.place}
                    </small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              ))}
              {!upcoming.length && (
                <button className="resume" onClick={() => go('events')}>
                  <span className="datebox">
                    <CalendarDays />
                  </span>
                  <span>
                    <b>看看最近的活动</b>
                    <small>报名之后，日程会显示在这里</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
