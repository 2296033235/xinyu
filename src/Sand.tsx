import { online } from './cloud'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  Box,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  FolderOpen,
  History,
  LockKeyhole,
  Mountain,
  MousePointer2,
  Move3d,
  Orbit,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scan,
  Sparkles,
  Trash2,
  Undo2,
  Waves,
  Wind,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { api, localTime, type PageProps } from './shared'
import {
  catalogue,
  clamp,
  limit,
  maxPieces,
  names,
  point,
  replay,
  round,
  starter,
  type Brush,
  type Point,
  type Shape,
  type Step,
  type Stroke,
} from './sand-state'
import { createPlan, createStudio, type Studio, type Thumbs } from './sand-scene'
import './sand.css'

type Meta = { id: string; title: string; steps: number; updated: number; version: number }
type Work = Meta & { history: Step[] }
type Mode = 'move' | Brush
type Panel = 'save' | 'gallery' | 'invite' | 'new' | 'help' | ''
type Gesture = {
  pointer: number
  u: number
  v: number
  origin: Point | null
  id: number | null
  stroke?: Stroke
  delta?: Step
  orbit?: boolean
}
const groups = [...new Set(catalogue.map((x) => x[0]))]
const tools: [Mode, string, typeof Waves][] = [
  ['move', '摆放', MousePointer2],
  ['up', '堆沙', Mountain],
  ['down', '挖沙', ArrowDownToLine],
  ['water', '引水', Waves],
  ['smooth', '抹平', Wind],
]
const failure = (e: unknown) => (e instanceof Error ? e.message : '暂时无法完成，请重试')
function Icon({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className="sand-icon"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="sand-modal"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sand-inside">
        <div className="sand-row">
          <h2>{title}</h2>
          <Icon label="关闭" onClick={close}>
            <X />
          </Icon>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Invitation({ labels, close }: { labels: string[]; close: () => void }) {
  const [checks, setChecks] = useState<number[]>([labels.length - 1])
  const [note, setNote] = useState(''),
    [confirmed, confirm] = useState(false)
  const [busy, setBusy] = useState(false),
    [answer, setAnswer] = useState(''),
    [urgent, setUrgent] = useState(false),
    [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  function reset() {
    setAnswer('')
    setError('')
    confirm(false)
    setUrgent(false)
  }
  async function submit() {
    if (!confirmed || busy || !checks.length) return
    const control = new AbortController()
    request.current = control
    setBusy(true)
    reset()
    try {
      const changes = labels.filter((_, i) => checks.includes(i))
      const result = await api('/sand/invite', { changes, note, consent: true }, control.signal)
      setAnswer(result.answer)
      setUrgent(!!result.urgent)
    } catch (err) {
      if (!control.signal.aborted) setError(failure(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="邀请 AI 一起看看" close={close}>
      <p>
        {online
          ? 'Cloudflare Workers AI 将收到此次选择的虚构示例。'
          : '本机模型只能看到这次勾选的变化和你写下的话。'}
        作品的意义由你决定。关闭后，本次讲述与回应不会存入作品。
      </p>
      <div className="sand-row">
        <b>分享哪些变化</b>
        <small>{checks.length} / 8 项</small>
      </div>
      <div className="sand-checks">
        {labels
          .map((label, i) => ({ label, i }))
          .reverse()
          .map(({ label, i }) => (
            <label key={i}>
              <input
                type="checkbox"
                disabled={busy || (!checks.includes(i) && checks.length >= 8)}
                checked={checks.includes(i)}
                onChange={() => {
                  setChecks((a) => (a.includes(i) ? a.filter((x) => x !== i) : [...a, i]))
                  reset()
                }}
              />
              <span>{i + 1}</span>
              {label}
            </label>
          ))}
      </div>
      <label className="sand-field">
        这次你想说什么
        <textarea
          placeholder="可以说说刚才的调整，也可以留空"
          rows={2}
          value={note}
          disabled={busy}
          maxLength={400}
          onChange={(e) => {
            setNote(e.target.value)
            reset()
          }}
        />
      </label>
      {answer && (
        <div role="status" className="sand-answer">
          <b>{urgent ? '请先获得即时帮助' : 'AI 回应'}</b>
          <p>{answer}</p>
          {urgent && (
            <>
              <a className="btn primary" href="tel:120">
                拨打 120
              </a>
              <p>关闭此窗口后，也可从顶部打开专业帮助。</p>
            </>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!busy && (
        <label className="sand-consent">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={!checks.length}
            onChange={(e) => confirm(e.target.checked)}
          />
          同意将以上内容分享给{online ? '云端' : '本机'} AI，仅限本次
        </label>
      )}
      <div className="sand-actions">
        <button className="btn" onClick={close}>
          {busy ? '停止并关闭' : '回到沙盘'}
        </button>
        <button className="btn primary" disabled={!confirmed || busy || !checks.length} onClick={submit}>
          <Sparkles size={16} />
          {busy ? '正在倾听…' : '发送邀请'}
        </button>
      </div>
    </Modal>
  )
}

export default function Sand({ toast }: PageProps) {
  const [history, setHistory] = useState<Step[]>(starter),
    [index, seek] = useState(starter.length)
  const [initial, setInitial] = useState(JSON.stringify(starter)),
    [work, setWork] = useState<Meta | null>(null)
  const [items, setItems] = useState<Meta[]>([]),
    [first, setFirst] = useState(true),
    [loading, setLoading] = useState(true)
  const [panel, setPanel] = useState<Panel>(''),
    [title, setTitle] = useState(''),
    [error, setError] = useState(''),
    [waiting, setWaiting] = useState(false)
  const [sample, setSample] = useState(true),
    [playing, play] = useState(false),
    [copy, setCopy] = useState(false)
  const [category, setCategory] = useState<string>(groups[0]),
    [selected, select] = useState<number | null>(null)
  const [mode, setMode] = useState<Mode>('move'),
    [radius, setRadius] = useState(0.96),
    [flat, setFlat] = useState(false)
  const [thumbs, setThumbs] = useState<Thumbs>({}),
    [preview, setPreview] = useState<Step | null>(null)
  const [cursor, setCursor] = useState<Point | null>(null),
    [moving, setMoving] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null),
    studio = useRef<Studio | null>(null),
    gesture = useRef<Gesture | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  const steps = useMemo(() => history.slice(0, index), [history, index])
  const dirty = initial !== JSON.stringify(steps)
  const state = useMemo(
    () => replay(preview && index < limit ? [...steps, preview] : steps),
    [steps, preview, index],
  )
  const piece = state.pieces.find((p) => p.id === selected)
  const brush = mode !== 'move'
  const isSample = sample && !dirty
  function stopGesture() {
    gesture.current = null
    setPreview(null)
    setMoving(false)
  }
  function clearSelection() {
    stopGesture()
    select(null)
    setCursor(null)
    setMode('move')
    play(false)
  }
  function reset(doc: Work | null, example = false) {
    const next = doc?.history ?? (example ? starter : [])
    setInitial(JSON.stringify(next))
    setHistory(next)
    seek(next.length)
    setWork(doc)
    setSample(example)
    setPanel('')
    setError('')
    clearSelection()
    studio.current?.camera(0, 0, 1, true)
  }
  function modal(p: Panel) {
    play(false)
    setError('')
    setPanel(p)
  }
  function close() {
    if (!waiting) modal('')
  }
  function mayDiscard() {
    return !dirty || window.confirm('当前修改尚未保存，确认放弃修改吗？')
  }
  async function list(which: 'initial' | 'gallery') {
    setError('')
    setLoading(true)
    try {
      const { items } = await api<{ items: Meta[] }>('/sand/list')
      setItems(items)
      if (which === 'initial' && items.length) reset(await api<Work>('/sand/work/' + items[0].id))
    } catch (e) {
      setError(failure(e))
    } finally {
      setFirst(false)
      setLoading(false)
    }
  }
  useEffect(() => {
    void list('initial')
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    const protect = (e: MouseEvent) => {
      if (
        !(e.target instanceof Element) ||
        !e.target.closest('.xy-header a[href^="#"],.xy-header button[aria-label="心屿首页"],.xy-main>.back')
      )
        return
      if (!window.confirm('离开后将丢失未保存的沙盘修改，确认离开吗？')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', protect, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', protect, true)
    }
  }, [dirty])
  useEffect(() => {
    if (first || !canvas.current) return
    const el = canvas.current
    const fallback = (event: Event) => {
      event.preventDefault()
      setFlat(true)
    }
    try {
      if (!flat && !el.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' })) {
        setFlat(true)
        return
      }
      studio.current = flat ? createPlan(el) : createStudio(el, setThumbs)
    } catch (e) {
      if (flat) throw e
      setFlat(true)
      return
    }
    const observer = new ResizeObserver(() => studio.current?.resize())
    observer.observe(el)
    studio.current.resize()
    el.addEventListener('webglcontextlost', fallback)
    return () => {
      observer.disconnect()
      el.removeEventListener('webglcontextlost', fallback)
      studio.current?.dispose()
      studio.current = null
    }
  }, [first, flat])
  useEffect(() => {
    studio.current?.draw({ state, selected, moving, marker: cursor, radius: brush ? radius : 0.21 })
  }, [state, selected, moving, cursor, brush, radius, flat, first])
  useEffect(() => {
    if (!playing) return
    if (index >= history.length) {
      play(false)
      return
    }
    const id = window.setTimeout(() => seek((i) => i + 1), 760)
    return () => clearTimeout(id)
  }, [playing, index, history])
  async function load(doc: Meta) {
    if (!mayDiscard()) return
    setWaiting(true)
    setError('')
    try {
      reset(await api<Work>('/sand/work/' + doc.id))
    } catch (e) {
      setError(failure(e))
    } finally {
      setWaiting(false)
    }
  }
  async function removeDoc(doc: Meta) {
    if (!window.confirm('确认删除《' + doc.title + '》及其回放记录？删除后无法恢复。')) return
    setWaiting(true)
    setError('')
    try {
      await api('/sand/delete/' + doc.id, { version: doc.version })
      setItems((a) => a.filter((x) => x.id !== doc.id))
      if (doc.id === work?.id) reset(null)
      toast('已删除私人作品')
    } catch (e) {
      setError(failure(e))
    } finally {
      setWaiting(false)
    }
  }
  function openSave(asCopy = false) {
    const keep = !!work && (asCopy || index < history.length)
    setTitle(
      (work?.title || (sample ? '溪边小屋' : '无题')).slice(0, keep ? 43 : 48) + (keep ? ' · 副本' : ''),
    )
    setCopy(keep)
    modal('save')
  }
  async function save() {
    if (waiting || !title.trim()) return
    setError('')
    setWaiting(true)
    try {
      const meta = await api<Meta>('/sand/save', {
        title,
        history: steps,
        ...(work && !copy ? { id: work.id, version: work.version } : {}),
      })
      setWork(meta)
      setInitial(JSON.stringify(steps))
      setSample(false)
      setHistory(steps)
      toast('已保存到私人作品馆')
      setPanel('')
    } catch (e) {
      setError(failure(e))
    } finally {
      setWaiting(false)
    }
  }
  function travel(i: number) {
    clearSelection()
    seek(clamp(i, 0, history.length))
  }
  function record(step: Step) {
    play(false)
    if (index >= limit) {
      toast('已达 256 步，请先保存，或回到较早一步继续。')
      return
    }
    const next = [...steps, step]
    setHistory(next)
    seek(next.length)
  }
  function add(shape: Shape, where?: Point) {
    if (state.pieces.length >= maxPieces) {
      toast('沙盘最多放 60 件沙具，请先收起一件。')
      return
    }
    if (index >= limit) {
      toast('已达 256 步，请先保存，或回到较早一步继续。')
      return
    }
    const keys = new Set(steps.map((s) => (s.op === 'place' ? s.id : 0)))
    let id = 1
    while (keys.has(id)) id++
    let [x, z] = where ?? [0, 0]
    if (!where) {
      for (let i = 0; i < 56 && state.pieces.some((p) => Math.hypot(p.x - x, p.z - z) < 0.99); i++) {
        ;[x, z] = point(
          Math.cos(2.4 * i) * Math.sqrt(i + 0.6) * 0.71,
          Math.sin(2.4 * i) * Math.sqrt(i + 0.6) * 0.63,
        )
      }
    }
    clearSelection()
    record({ op: 'place', id, shape, x, z, angle: 13, scale: 1 })
    select(id)
    if (window.innerWidth < 660 && surface.current && surface.current.getBoundingClientRect().top < 0)
      surface.current.scrollIntoView({ block: 'center' })
  }
  function tool(next: Mode) {
    clearSelection()
    setMode(next)
  }
  function command(e: KeyboardEvent<HTMLCanvasElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      travel(index + (e.shiftKey ? 1 : -1))
      return
    }
    if (e.key === 'Escape') {
      clearSelection()
      return
    }
    if (e.key === 'Delete' && piece) {
      record({ op: 'remove', id: piece.id })
      select(null)
      return
    }
    if (e.key === 'Enter' && mode !== 'move') {
      record({ op: 'paint', brush: mode, radius, path: [cursor ?? [0, 0]] })
      return
    }
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0,
      dz = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (e.shiftKey || (!piece && !brush)) studio.current?.camera(dx * 12, -dz * 8, 1)
    else if (piece) {
      const [x, z] = point(piece.x + dx * 0.32, piece.z + dz * 0.32)
      if (x !== piece.x || z !== piece.z) record({ op: 'move', id: piece.id, x, z })
    } else setCursor((old) => point((old?.[0] ?? 0) + dx * 0.35, (old?.[1] ?? 0) + dz * 0.35))
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary || e.button !== 0 || !studio.current) return
    play(false)
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus({ preventScroll: true })
    const { p, id } = studio.current.hit(e.clientX, e.clientY)
    const g: Gesture = { pointer: e.pointerId, u: e.clientX, v: e.clientY, origin: p, id }
    if (mode !== 'move') {
      if (p) {
        g.stroke = { op: 'paint', brush: mode, path: [p], radius }
        g.delta = g.stroke
        setPreview(g.stroke)
        setCursor(p)
      }
    } else if (id != null) {
      select(id)
      setCursor(null)
    } else {
      select(null)
      g.orbit = true
    }
    gesture.current = g
  }
  function drag(e: PointerEvent<HTMLCanvasElement>) {
    const g = gesture.current
    if (!studio.current || !e.isPrimary) return
    if (!g) {
      if (brush && e.pointerType === 'mouse') setCursor(studio.current.hit(e.clientX, e.clientY).p)
      return
    }
    if (g.pointer !== e.pointerId) return
    if (g.orbit) {
      studio.current.camera((g.u - e.clientX) * 0.35, (e.clientY - g.v) * 0.22, 1)
      g.u = e.clientX
      g.v = e.clientY
      return
    }
    const { p } = studio.current.hit(e.clientX, e.clientY)
    if (!p) return
    if (!g.stroke && mode !== 'move') {
      g.stroke = { op: 'paint', brush: mode, path: [p], radius }
      g.delta = g.stroke
      setCursor(p)
    } else if (g.stroke) {
      const path = g.stroke.path,
        [x, z] = path[path.length - 1],
        dist = Math.hypot(p[0] - x, p[1] - z)
      if (dist < 0.093) return
      const count = Math.ceil(dist / 0.22)
      for (let i = 1; i <= count && path.length < 80; i++)
        path.push(point(x + ((p[0] - x) * i) / count, z + ((p[1] - z) * i) / count))
      g.delta = { ...g.stroke, path: [...path] }
      setCursor(p)
    } else if (g.id != null) {
      if (Math.hypot(e.clientX - g.u, e.clientY - g.v) < 3 && !g.delta) return
      const obj = replay(steps).pieces.find((q) => q.id === g.id)
      if (!obj) return
      const [x, z] = g.origin ? point(obj.x + p[0] - g.origin[0], obj.z + p[1] - g.origin[1]) : p
      g.delta = { op: 'move', id: g.id, x, z }
      setMoving(true)
    }
    if (g.delta) setPreview(g.delta)
  }
  function release(e: PointerEvent<HTMLCanvasElement>) {
    const g = gesture.current
    if (g?.pointer !== e.pointerId) return
    if (g.delta) record(g.delta)
    stopGesture()
    setCursor(null)
  }
  if (first)
    return (
      <div className="panel" role="status">
        正在铺好沙面…
      </div>
    )
  return (
    <div className="sand">
      <div className="sand-row sand-head">
        <div>
          <h1>心理沙盘</h1>
          <p>
            <LockKeyhole size={13} />
            <span>{work?.title || (sample ? '溪边小屋' : '空白沙盘')}</span>
            {dirty
              ? ' · 有未保存的修改'
              : isSample
                ? ' · 可编辑示例'
                : work
                  ? ' · 仅自己可见'
                  : ' · 临时创作'}
          </p>
        </div>
        <div className="sand-actions">
          <Icon label="操作说明" onClick={() => modal('help')}>
            <CircleHelp />
          </Icon>
          <button className="btn" onClick={() => modal('new')}>
            <Plus size={17} />
            新建
          </button>
          <button
            className="btn"
            onClick={() => {
              modal('gallery')
              void list('gallery')
            }}
          >
            <FolderOpen size={17} />
            作品馆
          </button>
          <button className="btn primary" onClick={() => openSave()}>
            <Save size={16} />
            保存作品
          </button>
        </div>
      </div>
      {!panel && error && (
        <p role="alert">
          {error}　
          <button
            onClick={() => {
              modal('gallery')
              void list('gallery')
            }}
          >
            打开作品馆重试
          </button>
        </p>
      )}
      {flat && (
        <p role="status">
          当前设备无法显示 WebGL 三维视图，已切换为可编辑的俯视图。
          <button onClick={() => setFlat(false)}>重试三维显示</button>
        </p>
      )}
      <div className="sand-layout">
        <div className="sand-studio">
          <div className="sand-surface" ref={surface}>
            <div className="sand-row sand-tools">
              <div className="sand-glass">
                {tools.map(([key, label, I]) => (
                  <button key={key} title={label} aria-pressed={mode === key} onClick={() => tool(key)}>
                    <I size={17} />
                    {label}
                  </button>
                ))}
              </div>
              <div className="sand-glass">
                <Icon label="撤销" disabled={!index} onClick={() => travel(index - 1)}>
                  <Undo2 />
                </Icon>
                <Icon label="重做" disabled={index >= history.length} onClick={() => travel(index + 1)}>
                  <Redo2 />
                </Icon>
              </div>
            </div>
            <canvas
              key={flat ? 'map' : 'space'}
              className={brush ? 'painting' : ''}
              ref={canvas}
              tabIndex={0}
              aria-label="私人创作沙面"
              aria-describedby="sand-hint"
              onKeyDown={command}
              onPointerDown={start}
              onPointerMove={drag}
              onPointerUp={release}
              onPointerCancel={stopGesture}
              onPointerLeave={() => {
                if (!gesture.current) setCursor(null)
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const shape = catalogue.find(
                  ([, key]) => key === e.dataTransfer.getData('application/x-sand'),
                )?.[1]
                const p = studio.current?.hit(e.clientX, e.clientY).p
                if (shape && p) add(shape, p)
              }}
            />
            <div className="sand-row sand-foot">
              {piece ? (
                <div className="sand-glass sand-transform">
                  <b>{names[piece.shape]}</b>
                  <Icon
                    label="向左旋转"
                    onClick={() => record({ op: 'turn', id: piece.id, angle: (piece.angle + 15) % 360 })}
                  >
                    <RotateCcw />
                  </Icon>
                  <Icon
                    label="向右旋转"
                    onClick={() => record({ op: 'turn', id: piece.id, angle: (piece.angle + 345) % 360 })}
                  >
                    <RotateCw />
                  </Icon>
                  <Icon
                    label="缩小沙具"
                    disabled={piece.scale <= 0.5}
                    onClick={() =>
                      record({ op: 'resize', id: piece.id, scale: round(Math.max(0.5, piece.scale - 0.15)) })
                    }
                  >
                    <ZoomOut />
                  </Icon>
                  <Icon
                    label="放大沙具"
                    disabled={piece.scale >= 2}
                    onClick={() =>
                      record({ op: 'resize', id: piece.id, scale: round(Math.min(2, piece.scale + 0.15)) })
                    }
                  >
                    <ZoomIn />
                  </Icon>
                  <Icon
                    label="收起沙具"
                    onClick={() => {
                      record({ op: 'remove', id: piece.id })
                      select(null)
                    }}
                  >
                    <Trash2 />
                  </Icon>
                  <Icon label="取消选择" onClick={() => select(null)}>
                    <X />
                  </Icon>
                </div>
              ) : brush ? (
                <label className="sand-glass sand-radius">
                  笔触大小
                  <input
                    type="range"
                    min=".35"
                    max="1.7"
                    step=".01"
                    value={radius}
                    onChange={(e) => setRadius(+e.target.value)}
                  />
                </label>
              ) : (
                <span id="sand-hint">
                  <Move3d size={15} />
                  {flat ? '拖动沙具改变位置' : '拖动空白处转动视角，拖动沙具移动'}
                </span>
              )}
              <div className="sand-glass sand-view">
                {!flat && (
                  <>
                    <Icon label="向左查看" onClick={() => studio.current?.camera(-28, 0, 1)}>
                      <ChevronLeft />
                    </Icon>
                    <Icon label="俯视沙盘" onClick={() => studio.current?.camera(0, 90, 1)}>
                      <Orbit />
                    </Icon>
                    <Icon label="向右查看" onClick={() => studio.current?.camera(28, 0, 1)}>
                      <ChevronRight />
                    </Icon>
                  </>
                )}
                <Icon label="拉远视角" onClick={() => studio.current?.camera(0, 0, 0.86)}>
                  <ZoomOut />
                </Icon>
                <Icon label="拉近视角" onClick={() => studio.current?.camera(0, 0, 1.16)}>
                  <ZoomIn />
                </Icon>
                <Icon label="复位视角" onClick={() => studio.current?.camera(0, 0, 1, true)}>
                  <Scan />
                </Icon>
              </div>
            </div>
          </div>
          <div className="sand-timeline">
            <button
              disabled={!history.length}
              onClick={() => {
                if (playing) {
                  play(false)
                  return
                }
                clearSelection()
                if (index >= history.length) seek(0)
                play(true)
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {playing ? '暂停' : '回放'}
            </button>
            <input
              type="range"
              min={0}
              max={history.length}
              aria-label="创作进度"
              value={index}
              disabled={!history.length}
              onChange={(e) => travel(+e.target.value)}
            />
            <small>
              {index} / {history.length}
            </small>
            <span>{state.labels[index - 1] || '空白沙面'}</span>
            {index < history.length && !playing && (
              <button className="sand-continue" onClick={() => openSave(true)}>
                <Copy size={14} />
                另存此刻
              </button>
            )}
          </div>
        </div>
        <aside className="sand-shelf">
          <div className="sand-row">
            <h2>沙具架</h2>
            <button
              aria-pressed={category === 'placed'}
              onClick={() => setCategory(category === 'placed' ? groups[0] : 'placed')}
            >
              <Box size={16} />
              已放置 {state.pieces.length}
            </button>
          </div>
          <div className="sand-cats">
            {groups.map((cat) => (
              <button key={cat} aria-pressed={category === cat} onClick={() => setCategory(cat)}>
                {cat}
              </button>
            ))}
          </div>
          {category === 'placed' ? (
            <div className="sand-placed">
              {state.pieces.length === 0 && <p>选一个分类，放下第一件沙具。</p>}
              {state.pieces.map((p, i) => (
                <button
                  key={p.id}
                  aria-pressed={p.id === selected}
                  onClick={() => {
                    tool('move')
                    select(p.id)
                    canvas.current?.focus()
                  }}
                >
                  {thumbs[p.shape] && <img src={thumbs[p.shape]} alt="" />}
                  {names[p.shape]}
                  <small>{i + 1}</small>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="sand-grid" key={category}>
                {catalogue
                  .filter(([cat]) => cat === category)
                  .map(([, shape, label]) => (
                    <button
                      key={shape}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('application/x-sand', shape)}
                      title={'放置' + label}
                      onClick={() => add(shape)}
                    >
                      {thumbs[shape] ? (
                        <img alt="" draggable={false} src={thumbs[shape]} />
                      ) : (
                        <Box size={24} />
                      )}
                      <span>{label}</span>
                    </button>
                  ))}
              </div>
              <p className="sand-note">轻点添加，或拖到沙面指定位置。</p>
            </>
          )}
          <div className="sand-invite">
            <p>{index ? '挑几处变化，聊聊你的创作。' : '先留下一个创作步骤，就可以邀请 AI。'}</p>
            <button className="btn" disabled={!index} onClick={() => modal('invite')}>
              <Sparkles size={16} />
              邀请 AI 看看
            </button>
          </div>
        </aside>
      </div>
      {panel === 'invite' && <Invitation close={close} labels={state.labels.slice(0, index)} />}
      {panel === 'save' && (
        <Modal close={close} title="保存私人作品">
          <p>仅你能重新打开作品并回放到这一步的 {index} 个变化。AI 邀请内容不会保存。</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <label className="sand-field">
              作品名称
              <input maxLength={48} required value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            {work && (
              <label className="sand-consent">
                <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
                另存副本，保留原作
              </label>
            )}
            {!copy && index < history.length && <p>此操作会舍弃之后的 {history.length - index} 步记录。</p>}
            {error && <p role="alert">{error}</p>}
            <div className="sand-actions">
              <button className="btn" type="button" onClick={close}>
                取消
              </button>
              <button disabled={!title.trim() || waiting} className="btn primary">
                {waiting ? '正在保存…' : copy ? '保存副本' : work ? '更新作品' : '保存'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {panel === 'gallery' && (
        <Modal close={close} title="私人作品馆">
          <p>仅自己可见。打开作品即可从任意一步继续。</p>
          {loading ? (
            <p role="status">正在取回作品…</p>
          ) : error ? (
            <p role="alert">
              {error} <button onClick={() => void list('gallery')}>重试</button>
            </p>
          ) : !items.length ? (
            <p>还没有保存的作品。随时可以保存，也可以只在这次停留时创作。</p>
          ) : (
            <div className="sand-list">
              {items.map((item) => (
                <div key={item.id}>
                  <button disabled={waiting} onClick={() => void load(item)}>
                    <b>{item.title}</b>
                    <small>
                      {localTime(item.updated)}　{item.steps} 步
                    </small>
                  </button>
                  <button disabled={waiting} className="btn" onClick={() => void load(item)}>
                    打开
                  </button>
                  <Icon label={'删除' + item.title} disabled={waiting} onClick={() => void removeDoc(item)}>
                    <Trash2 />
                  </Icon>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
      {panel === 'new' && (
        <Modal title="新建沙盘" close={close}>
          <p>
            {dirty
              ? '当前的修改尚未保存。新建后，这些修改将会丢失。'
              : '可从空白沙面开始，或在溪边小屋的基础上继续创作。'}
          </p>
          <div className="sand-actions">
            <button className="btn" onClick={() => reset(null, true)}>
              溪边小屋
            </button>
            <button className="btn primary" onClick={() => reset(null)}>
              空白沙盘
            </button>
          </div>
        </Modal>
      )}
      {panel === 'help' && (
        <Modal title="在沙盘上创作" close={close}>
          <h3>
            <Move3d size={18} />
            摆放与塑形
          </h3>
          <p>
            从沙具架添加物件，拖动调整位置。选中后可转动、缩放或收起。选堆沙、挖沙、引水或抹平后，在沙面轻点或涂画。每次涂画最多采样
            80 个点。
          </p>
          <h3>
            <History size={18} />
            回放与保存
          </h3>
          <p>
            拖动进度滑块回看过去。回看后直接修改会替换后续步骤，可以先点“另存此刻”保留原作。每件作品支持 60
            个沙具、256 步记录。退出前请手动保存。
          </p>
          <h3>
            <BookOpen size={18} />
            键盘操作
          </h3>
          <p>
            从“已放置”选择沙具，方向键移动，Delete 收起，Esc
            取消。选中笔触后，聚焦沙面，用方向键挪动光标，回车应用。Shift 加方向键转动视角，Ctrl 或 ⌘ 加 Z
            撤销。
          </p>
        </Modal>
      )}
    </div>
  )
}
