import { useEffect, useRef, useState } from 'react'
import { Camera, Pause, Play, RotateCcw, Undo2 } from 'lucide-react'
import { api, type PageProps } from './shared'
import './wellbeing.css'
const games = ['潮汐呼吸', '放下烦恼', '指尖花园', '表情花开']
function Breath() {
  const [run, start] = useState(false),
    [time, setTime] = useState(0)
  useEffect(() => {
    if (!run) return
    const t = setInterval(() => setTime((v) => Math.min(60, v + 1)), 1000)
    return () => clearInterval(t)
  }, [run])
  const done = time === 60
  return (
    <>
      <div className="breath-field">
        <div className={'orb' + (run ? ' running' : '') + (done ? ' finished' : '')}>
          <strong>{done ? '完成了' : !run ? '准备好时开始' : time % 10 < 4 ? '轻轻吸气' : '慢慢呼气'}</strong>
          <span>{60 - time} 秒</span>
        </div>
      </div>
      <p>跟着圆环舒适地呼吸。无需屏气，不舒服就停下来。</p>
      <div className="row">
        <button className="btn primary" disabled={done} onClick={() => start(!run)}>
          {run && !done ? <Pause size={16} /> : <Play size={16} />}
          {run && !done ? '暂停' : '开始'}
        </button>
        <button
          className="btn"
          onClick={() => {
            start(false)
            setTime(0)
          }}
        >
          <RotateCcw size={16} />
          重来
        </button>
      </div>
    </>
  )
}
function Release() {
  const [value, set] = useState(''),
    [sent, send] = useState(false)
  return (
    <>
      <p>把想放下的事写在纸上，轻触送走。文字只留在当前页面。</p>
      <div className="release">
        {sent ? (
          <div className="paper-boat">⛵</div>
        ) : (
          <textarea
            maxLength={350}
            rows={6}
            aria-label="想放下的话"
            value={value}
            placeholder="这会儿，先把它放在这里…"
            onChange={(e) => set(e.target.value)}
          />
        )}
      </div>
      <button
        className="btn primary"
        disabled={!sent && !value.trim()}
        onClick={() => {
          set('')
          send(!sent)
        }}
      >
        {sent ? '再写一张' : '让它漂走'}
      </button>
    </>
  )
}
function Garden() {
  const colors = ['#c57946', '#42816b', '#a178ac', '#cf875e', '#e4ae3f']
  const [points, set] = useState<number[][]>([]),
    [color, choose] = useState(0)
  return (
    <>
      <p>选一种颜色，点在想让花朵盛开的地方。用键盘也能在画面中种花。</p>
      <button
        className="garden"
        aria-label="种下一朵花"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          set([
            ...points.slice(-119),
            [
              e.detail ? (e.clientX - r.left) / r.width : Math.random(),
              e.detail ? (e.clientY - r.top) / r.height : Math.random(),
              color,
              Math.random() * 35 + 25,
            ],
          ])
        }}
      >
        {points.map(([x, y, c, w], i) => (
          <svg width={w} key={i} viewBox="0 0 100 100" style={{ left: x * 100 + '%', top: y * 100 + '%' }}>
            {Array.from({ length: 7 }, (_, i) => (
              <ellipse
                key={i}
                cx="50"
                cy="24"
                rx="13"
                ry="22"
                transform={'rotate(' + i * 51 + ' 50 50)'}
                fill={colors[c]}
                opacity=".79"
              />
            ))}
            <circle cx="50" cy="50" r="13" fill="#fff2ca" />
          </svg>
        ))}
      </button>
      <div className="row">
        {colors.map((c, i) => (
          <button
            className="paint"
            aria-pressed={i === color}
            style={{ background: c }}
            aria-label={'花色 ' + (i + 1)}
            key={c}
            onClick={() => choose(i)}
          />
        ))}
        <button className="btn" onClick={() => set(points.slice(0, -1))}>
          <Undo2 size={15} />
          撤销
        </button>
        <button className="btn" onClick={() => set([])}>
          清空
        </button>
      </div>
    </>
  )
}
function Bloom() {
  const [source, set] = useState('手动'),
    [amount, change] = useState(0.35),
    [pause, toggle] = useState(false),
    [notice, msg] = useState('')
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (pause) return
    if (source === '示例人像') {
      const timer = setInterval(() => change(0.5 + Math.sin(Date.now() / 700) * 0.46), 80)
      return () => clearInterval(timer)
    }
    if (source !== '摄像头') return
    let live = true,
      stream: MediaStream | undefined,
      model: import('@mediapipe/tasks-vision').FaceLandmarker | undefined,
      timer: number
    const video = ref.current!
    const release = () => {
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      video.srcObject = null
      model?.close()
      model = undefined
    }
    const onHide = () => {
      if (document.hidden) {
        release()
        toggle(true)
      }
    }
    document.addEventListener('visibilitychange', onHide)
    async function begin() {
      msg('等待本机摄像头许可…')
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 360, height: 260 },
          audio: false,
        })
        if (!live) return release()
        msg('正在载入本机动作识别…')
        const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision')
        model = await FaceLandmarker.createFromOptions(
          await FilesetResolver.forVisionTasks(import.meta.env.BASE_URL + 'vision'),
          {
            baseOptions: { modelAssetPath: import.meta.env.BASE_URL + 'face.task' },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
          },
        )
        if (!live) return release()
        video.srcObject = stream
        await video.play()
        const loop = () => {
          if (!live || !model) return
          try {
            const face = model.detectForVideo(video, performance.now()).faceBlendshapes[0]?.categories
            msg(face ? '试着轻轻上扬嘴角，看看花瓣怎样变化。' : '把脸放在画面中央，或切回手动。')
            if (face)
              change(
                face.filter((c) => c.categoryName.startsWith('mouthSmile')).reduce((n, c) => n + c.score, 0) /
                  2,
              )
            timer = window.setTimeout(loop, 120)
          } catch {
            release()
            set('手动')
            msg('本机识别暂停，已切换手动。')
          }
        }
        loop()
      } catch {
        release()
        if (live) {
          set('手动')
          msg('摄像头或本机识别不可用，已切换手动。')
        }
      }
    }
    begin()
    return () => {
      live = false
      release()
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [pause, source])
  return (
    <>
      <p>
        默认手动。开启摄像头后，嘴角动作只在本机即时控制花瓣，不保存、不上传，也不用于推断心情。切换、暂停或离开即停止采集。
      </p>
      <div className="choice">
        {['手动', '示例人像', '摄像头'].map((s) => (
          <button
            key={s}
            aria-pressed={s === source}
            onClick={() => {
              msg('')
              set(s)
              toggle(false)
            }}
          >
            {s === '摄像头' && <Camera size={15} />} {s}
          </button>
        ))}
      </div>
      <div className="bloom">
        <video ref={ref} muted playsInline hidden={source !== '摄像头' || pause} />
        {source === '示例人像' && (
          <svg viewBox="0 0 120 140" width="112">
            <path d="M8 138Q16 102 58 103Q103 103 112 138" fill="#588579" />
            <ellipse cx="60" cy="65" rx="43" ry="50" fill="#efc9aa" />
            <path d="M17 70C-5 2 119 -23 104 65Q74 52 59 26Q42 53 17 70" fill="#4c443c" />
            <path d="M39 67h7M74 67h7" strokeWidth="5" stroke="#4c443c" strokeLinecap="round" />
            <path
              d={'M43 88Q60 ' + (88 + amount * 22) + ' 77 88'}
              fill="none"
              stroke="#9d5948"
              strokeWidth="3"
            />
          </svg>
        )}
        <svg viewBox="0 0 200 200" width="200">
          {Array.from({ length: 10 }, (_, i) => (
            <ellipse
              key={i}
              cx="100"
              cy={78 - amount * 21}
              rx={12 + amount * 9}
              ry={23 + amount * 24}
              transform={'rotate(' + 36 * i + ' 100 100)'}
              fill={i % 2 ? '#ffa789' : '#e88b78'}
              opacity=".72"
            />
          ))}
          <circle cx="100" cy="100" r="18" fill="#f9c865" />
        </svg>
      </div>
      <small role="status">{notice}</small>
      {source === '手动' && (
        <input
          aria-label="花瓣开合"
          type="range"
          min="0"
          max="1"
          step=".01"
          disabled={pause}
          value={amount}
          onChange={(e) => change(+e.target.value)}
        />
      )}
      <button className="btn" onClick={() => toggle(!pause)}>
        {pause ? '继续' : '暂停'}
      </button>
    </>
  )
}
export default function Relax({ go, toast }: PageProps) {
  const [game, select] = useState(0),
    [mood, choose] = useState(''),
    [saved, save] = useState(false)
  const Game = [Breath, Release, Garden, Bloom][game]
  return (
    <div className="stack">
      <h1>放松一下</h1>
      <div className="choice">
        {games.map((t, i) => (
          <button key={t} aria-pressed={game === i} onClick={() => select(i)}>
            {t}
          </button>
        ))}
      </div>
      <div className="chat-layout">
        <section className="panel stack game">
          <Game />
        </section>
        <aside className="panel stack">
          <h2>此刻感觉如何？</h2>
          <p className="muted">由你自己判断。选择并确认后，才会记录到私人空间。</p>
          <div className="row">
            {['轻松', '平静', '疲倦', '烦躁', '低落'].map((m) => (
              <button
                className={m === mood ? 'btn primary' : 'btn'}
                key={m}
                onClick={() => {
                  choose(m)
                  save(false)
                }}
              >
                {m}
              </button>
            ))}
          </div>
          <button
            disabled={!mood || saved}
            className="btn primary"
            onClick={() =>
              api('/mood', { mood })
                .then(() => {
                  save(true)
                  toast('已记录到我的心情足迹')
                })
                .catch((e) => toast(e.message))
            }
          >
            {saved ? '已记录' : '确认记录'}
          </button>
          <button className="btn" onClick={() => go('home')}>
            {saved ? '结束练习' : '仅体验，结束练习'}
          </button>
        </aside>
      </div>
    </div>
  )
}
