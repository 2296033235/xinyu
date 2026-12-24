/** A deterministic, replayable document. All writes are normalised by the server. */
export const catalogue = [
  ['自然', 'cedar', '雪松'],
  ['自然', 'bloom', '花树'],
  ['自然', 'rock', '卵石'],
  ['自然', 'reed', '芦苇'],
  ['建筑', 'home', '小屋'],
  ['建筑', 'bridge', '木桥'],
  ['建筑', 'tower', '灯塔'],
  ['建筑', 'bench', '长椅'],
  ['人物', 'traveler', '旅人'],
  ['人物', 'reader', '读书人'],
  ['人物', 'duo', '同行者'],
  ['动物', 'fox', '狐狸'],
  ['动物', 'sheep', '绵羊'],
  ['动物', 'duck', '水鸟'],
  ['象征', 'boat', '帆船'],
  ['象征', 'lamp', '提灯'],
  ['象征', 'arch', '拱门'],
  ['象征', 'star', '星星'],
] as const
export type Shape = (typeof catalogue)[number][1]
export type Brush = 'up' | 'down' | 'water' | 'smooth'
export type Point = [number, number]
export type Piece = { id: number; shape: Shape; x: number; z: number; angle: number; scale: number }
export type Stroke = { op: 'paint'; brush: Brush; radius: number; path: Point[] }
export type Step =
  | ({ op: 'place' } & Piece)
  | Stroke
  | { op: 'move'; id: number; x: number; z: number }
  | { op: 'turn'; id: number; angle: number }
  | { op: 'resize'; id: number; scale: number }
  | { op: 'remove'; id: number }
export type SandState = { steps: Step[]; pieces: Piece[]; strokes: Stroke[]; labels: string[] }
export const limit = 256,
  maxPieces = 60
export const names = Object.fromEntries(catalogue.map(([, id, title]) => [id, title])) as Record<
  Shape,
  string
>
export const brushes: Record<Brush, string> = { up: '堆沙', down: '挖沙', water: '引水', smooth: '抹平' }
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const round = (n: number) => Math.round(n * 100) / 100
export const point = (x: number, z: number): Point => [
  round(clamp(x, -5.65, 5.65)),
  round(clamp(z, -3.65, 3.65)),
]
function where(x: number, z: number) {
  const a = x < -1.8 ? '左' : x > 1.8 ? '右' : ''
  const b = z < -1.2 ? '后方' : z > 1.2 ? '前方' : ''
  return a && b ? a + b : a ? a + '侧' : b || '中央'
}
const areas = ['左后方', '后方', '右后方', '左侧', '中央', '右侧', '左前方', '前方', '右前方']
/** Invitation only accepts descriptions from the same finite vocabulary as replay. */
export function validLabel(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 25) return false
  for (const area of areas) {
    for (const brush of Object.values(brushes)) if (value === '在' + area + brush) return true
    for (const name of Object.values(names)) {
      if (value === '在' + area + '放下' + name || value === '在' + area + '移动了' + name) return true
      if (areas.some((target) => value === name + '从' + area + '移到' + target)) return true
    }
  }
  return Object.values(names).some((n) =>
    ['转动了', '放大了', '缩小了', '收起了'].some((v) => value === v + n),
  )
}
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('沙盘步骤不完整或超出了范围')
}
function number(v: unknown, min: number, max: number) {
  check(typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max)
  return round(v)
}
function coords(x: unknown, z: unknown): Point {
  return [number(x, -5.65, 5.65), number(z, -3.65, 3.65)]
}
export function replay(input: unknown): SandState {
  check(Array.isArray(input) && input.length <= limit)
  const steps: Step[] = [],
    strokes: Stroke[] = [],
    labels: string[] = []
  const map = new Map<number, Piece>(),
    seen = new Set<number>()
  for (const a of input) {
    check(a && typeof a === 'object' && !Array.isArray(a))
    if (a.op === 'paint') {
      check(typeof a.brush === 'string' && Object.hasOwn(brushes, a.brush))
      check(Array.isArray(a.path) && a.path.length > 0 && a.path.length <= 80)
      const path = a.path.map((p: Point) => {
        check(Array.isArray(p) && p.length === 2)
        return coords(p[0], p[1])
      })
      const stroke: Stroke = { op: 'paint', brush: a.brush, radius: number(a.radius, 0.35, 1.7), path }
      steps.push(stroke)
      strokes.push(stroke)
      labels.push('在' + where(path[0][0], path[0][1]) + brushes[stroke.brush])
      continue
    }
    check(Number.isSafeInteger(a.id) && a.id > 0)
    const id = a.id
    if (a.op === 'place') {
      check(
        typeof a.shape === 'string' && Object.hasOwn(names, a.shape) && map.size < maxPieces && !seen.has(id),
      )
      const [x, z] = coords(a.x, a.z)
      const piece: Piece = {
        id,
        shape: a.shape,
        x,
        z,
        angle: number(a.angle, 0, 360),
        scale: number(a.scale, 0.5, 2),
      }
      map.set(id, piece)
      seen.add(id)
      steps.push({ op: 'place', ...piece })
      labels.push('在' + where(x, z) + '放下' + names[piece.shape])
      continue
    }
    const item = map.get(id)
    check(item)
    const name = names[item.shape]
    switch (a.op) {
      case 'move': {
        const [x, z] = coords(a.x, a.z)
        const from = where(item.x, item.z),
          to = where(x, z)
        labels.push(from === to ? '在' + to + '移动了' + name : name + '从' + from + '移到' + to)
        item.x = x
        item.z = z
        steps.push({ op: 'move', id, x, z })
        break
      }
      case 'turn':
        item.angle = number(a.angle, 0, 360)
        steps.push({ op: 'turn', id, angle: item.angle })
        labels.push('转动了' + name)
        break
      case 'resize': {
        const scale = number(a.scale, 0.5, 2)
        labels.push((scale > item.scale ? '放大了' : '缩小了') + name)
        item.scale = scale
        steps.push({ op: 'resize', id, scale })
        break
      }
      case 'remove':
        map.delete(id)
        steps.push({ op: 'remove', id })
        labels.push('收起了' + name)
        break
      default:
        check(false)
    }
  }
  return { steps, pieces: [...map.values()], strokes, labels }
}
export const starter: Step[] = [
  {
    op: 'paint',
    brush: 'up',
    radius: 1.7,
    path: [
      [-5.5, -3],
      [-4.6, -3],
      [-3.7, -3],
      [-3, -3],
    ],
  },
  {
    op: 'paint',
    brush: 'water',
    radius: 1.06,
    path: Array.from({ length: 32 }, (_, i): Point => [
      round(0.6 + Math.sin(i * 0.18) * 0.83),
      round(-3.65 + (i * 7.3) / 31),
    ]),
  },
  ...(
    [
      ['cedar', -4.6, -2.8, 0, 1.23],
      ['cedar', -3.7, -2.5, 0, 0.9],
      ['home', -2, -1.6, 18, 1.08],
      ['rock', -0.05, -1.35, 60, 0.9],
      ['cedar', -3.5, -0.45, 0, 0.68],
      ['bridge', 0.66, 0.13, 332, 1],
      ['bloom', 3.7, -1.8, 0, 1.22],
      ['bench', 3.6, -0.42, 328, 1],
      ['duck', -0.12, 2.6, 104, 0.96],
      ['reed', 0.75, 2.65, 14, 1],
      ['traveler', -1.28, 1.07, 74, 0.86],
      ['sheep', -3.53, 1.93, 122, 1],
      ['rock', 4.2, 2.42, 5, 1],
      ['reed', 3.71, 2.6, 28, 0.76],
      ['sheep', -4.18, 2.63, 116, 0.69],
    ] as [Shape, number, number, number, number][]
  ).map(([shape, x, z, angle, scale], i): Step => ({ op: 'place', shape, x, z, angle, scale, id: i + 1 })),
]
/** Sand heights relative to the water line. A stroke samples each vertex once. */
export const nx = 96,
  nz = 64
export function sculpt(strokes: Stroke[]) {
  const h = new Float32Array((nx + 1) * (nz + 1)).fill(0.13)
  const influence = new Float32Array(h.length)
  const touched: number[] = []
  for (const { brush, radius, path } of strokes) {
    const r = radius * 8
    for (const [x, z] of path) {
      const u = x * 8 + nx / 2,
        v = z * 8 + nz / 2
      for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(nz, v + r); j++)
        for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(nx, u + r); i++) {
          const k = i + j * (nx + 1)
          const power = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r)
          if (power <= influence[k]) continue
          if (!influence[k]) touched.push(k)
          influence[k] = power
        }
    }
    for (const k of touched) {
      const f = influence[k],
        edge = clamp(
          Math.min(
            k % (nx + 1),
            nx - (k % (nx + 1)),
            Math.floor(k / (nx + 1)),
            nz - Math.floor(k / (nx + 1)),
          ) / 4,
          0,
          1,
        )
      const falloff = f * f * (3 - 2 * f)
      if (brush === 'up') h[k] = Math.min(1.45, h[k] + 0.41 * falloff * edge)
      else if (brush === 'down') h[k] = Math.min(h[k], Math.max(0.014, h[k] - 0.42 * falloff))
      else if (brush === 'water') h[k] = Math.min(h[k], 0.13 - 0.4 * falloff)
      else h[k] += (0.13 - h[k]) * Math.min(1, falloff * 2)
      influence[k] = 0
    }
    touched.length = 0
  }
  return h
}
export function at(h: Float32Array, x: number, z: number) {
  const u = clamp((x + 6) * 8, 0, nx - 0.001),
    v = clamp((z + 4) * 8, 0, nz - 0.001)
  const i = Math.floor(u),
    j = Math.floor(v),
    a = u - i,
    b = v - j,
    k = i + j * (nx + 1)
  return Math.max(
    0,
    (1 - b) * ((1 - a) * h[k] + a * h[k + 1]) + b * ((1 - a) * h[k + nx + 1] + a * h[k + nx + 2]),
  )
}
