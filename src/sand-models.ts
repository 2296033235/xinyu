import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Shape } from './sand-state'

type Finish = 'wool' | 'clay' | 'wood' | 'glass' | 'sand' | 'water' | 'brass'
type Part = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
const ivory = '#ffefce',
  peat = '#5c4233',
  ink = '#343731',
  pine = '#3e775f',
  honey = '#efae44',
  red = '#bc533f'
const oak = '#bf8051',
  elm = '#946544',
  cobalt = '#426780',
  skin = '#ecb384'

/** Local seamless material samples. No external assets, fonts or requests. */
function fibreMap(mode: Finish) {
  let seed = 46177
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(256, 256)
  for (let k = 0; k < 65536; k++) {
    const x = k % 256,
      y = k >> 8
    const curl = Math.cos((x * Math.PI) / 128) * 2 + Math.sin(((x + y) * Math.PI) / 64)
    const value =
      mode === 'wood'
        ? 219 + 15 * Math.sin(y * 0.3927 + curl) + 10 * Math.sin(y * 1.47) + 16 * (next() - 0.5)
        : mode === 'water'
          ? 226 + 14 * Math.sin(y * 0.123 + curl) + 6 * Math.sin(x * 0.1 + curl)
          : mode === 'sand'
            ? 193 + next() * 62
            : 202 + next() * 53
    image.data.set([value, value, value, 255], k * 4)
  }
  ctx.putImageData(image, 0, 0)
  if (mode === 'water') {
    for (let i = 0; i < 88; i++) {
      const x = next() * 240,
        y = next() * 254
      ctx.lineWidth = 0.52 + next() * 0.35
      ctx.strokeStyle = '#ffffffba'
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(x + 2, y + 1.4, x + next() * 8 + 2, y + 0.25)
      ctx.stroke()
    }
  }
  if (mode === 'wool') {
    ctx.lineWidth = 0.7
    for (let i = 0; i < 5500; i++) {
      const x = next() * 256,
        y = next() * 256
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(x + 4, y + 3, x + next() * 13 - 6, y + next() * 15 - 7)
      ctx.strokeStyle = next() > 0.5 ? '#ffffffa0' : '#16160027'
      ctx.stroke()
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  if (mode === 'sand') map.repeat.set(5, 3.33)
  if (mode === 'water') map.repeat.set(2, 1.33)
  map.anisotropy = 4
  return map
}

export class Atelier {
  private mats = new Map<string, T.MeshStandardMaterial>()
  private shapes = new Map<Shape, T.Group>()
  private textures = new Map<Finish, T.CanvasTexture>()
  private primitives = new Map<string, T.BufferGeometry>()
  private group = new T.Group()

  material(color: string, finish: Finish = 'clay') {
    const key = color + finish
    let m = this.mats.get(key)
    if (m) return m
    const textured = ['wood', 'wool', 'sand', 'water'].includes(finish)
    if (textured && !this.textures.has(finish)) this.textures.set(finish, fibreMap(finish))
    const map = this.textures.get(finish) ?? null
    m = new T.MeshStandardMaterial({
      color,
      map,
      bumpMap: map,
      bumpScale: finish === 'wood' ? 0.012 : finish === 'water' ? 0.019 : 0.025,
      roughness:
        finish === 'clay'
          ? 0.32
          : finish === 'glass'
            ? 0.13
            : finish === 'brass'
              ? 0.25
              : finish === 'water'
                ? 0.22
                : 0.91,
      metalness: finish === 'brass' ? 0.42 : 0,
      transparent: finish === 'glass',
      opacity: finish === 'glass' ? 0.68 : 1,
      depthWrite: finish !== 'glass',
      emissive: finish === 'glass' ? 0x814019 : 0,
    })
    this.mats.set(key, m)
    return m
  }
  private part(
    kind: string,
    build: () => T.BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    finish: Finish,
  ) {
    if (!this.primitives.has(kind)) this.primitives.set(kind, build())
    const mesh = new T.Mesh(this.primitives.get(kind)!, this.material(color, finish))
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.receiveShadow = true
    mesh.castShadow = finish !== 'glass'
    this.group.add(mesh)
    return mesh
  }
  make(shape: Shape) {
    const cached = this.shapes.get(shape)
    if (cached) return cached.clone()
    this.group = new T.Group()
    const oval = (
      c: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      f: Finish = 'wool',
    ) => this.part('oval', () => new T.SphereGeometry(0.5, 24, 16), c, x, y, z, w, h, d, f)
    const box = (
      c: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      f: Finish = 'wood',
    ) => this.part('box', () => new RoundedBoxGeometry(1, 1, 1, 2, 0.09), c, x, y, z, w, h, d, f)
    const post = (
      c: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      f: Finish = 'wood',
      taper = 1,
    ) =>
      this.part('post' + taper, () => new T.CylinderGeometry(taper * 0.5, 0.5, 1, 28), c, x, y, z, w, h, d, f)
    const loop = (c: string, x: number, y: number, z: number, w: number, h: number, f: Finish = 'brass') =>
      this.part('ring', () => new T.TorusGeometry(0.45, 0.047, 10, 32), c, x, y, z, w, h, w, f)
    const face = (x: number, y: number, z: number, w: number) => {
      for (const s of [-1, 1]) oval(ink, x + s * w * 0.2, y, z + w * 0.46, 0.045, 0.061, 0.042, 'clay')
    }
    const trunk = (x: number, h: number) => post(elm, x, h / 2, 0, 0.17, h, 0.18, 'wood', 0.67)
    const human = (x: number, k: number, col: string, reading = false) => {
      const y = reading ? 0.44 * k : 0.51 * k
      for (const s of [-1, 1]) {
        const p = x + s * 0.118 * k
        post(cobalt, p, y * 0.52, reading ? 0.19 * k : 0, 0.175 * k, y, 0.17 * k, 'wool')
        if (reading) box(cobalt, p, y, 0.091 * k, 0.17 * k, 0.19 * k, 0.33 * k, 'wool')
        oval(peat, p, 0.074 * k, (reading ? 0.26 : 0.046) * k, 0.2 * k, 0.15 * k, 0.28 * k, 'clay')
        oval(col, x + s * 0.245 * k, y + 0.285 * k, 0.066 * k, 0.157 * k, 0.47 * k, 0.158 * k).rotation.x =
          reading ? -1.02 : -0.27
        oval(
          skin,
          x + s * 0.235 * k,
          y + (reading ? 0.18 : 0.085) * k,
          (reading ? 0.28 : 0.12) * k,
          0.145 * k,
          0.175 * k,
          0.153 * k,
          'clay',
        )
      }
      post(col, x, y + 0.23 * k, 0, 0.47 * k, 0.53 * k, 0.45 * k, 'wool', 0.8)
      oval(ivory, x, y + 0.5 * k, 0, 0.5 * k, 0.15 * k, 0.46 * k)
      oval(skin, x, y + 0.722 * k, 0, 0.49 * k, 0.51 * k, 0.49 * k, 'clay')
      face(x, y + 0.696 * k, 0.005 * k, 0.48 * k)
      oval(peat, x, y + 0.774 * k, -0.053 * k, 0.51 * k, 0.5 * k, 0.44 * k)
      oval(col, x, y + 0.887 * k, 0, 0.55 * k, 0.37 * k, 0.54 * k)
      post(col, x, y + 0.84 * k, 0, 0.57 * k, 0.106 * k, 0.55 * k, 'wool')
      oval(ivory, x, y + 1.085 * k, 0, 0.145 * k, 0.16 * k, 0.145 * k)
      if (reading) {
        post(elm, x, y / 2, -0.127 * k, 0.48 * k, y, 0.46 * k)
        for (const s of [-1, 1])
          box(
            ivory,
            x + s * 0.115 * k,
            y + 0.25 * k,
            0.34 * k,
            0.23 * k,
            0.27 * k,
            0.044 * k,
            'clay',
          ).rotation.set(-0.72, -s * 0.31, 0)
      } else box('#657763', x, y + 0.299 * k, -0.215 * k, 0.36 * k, 0.42 * k, 0.17 * k, 'wool')
    }
    switch (shape) {
      case 'cedar':
        trunk(0, 1.6)
        ;['#326850', '#538768', '#7d9b65'].forEach((color, i) => {
          const w = 1.36 - 0.23 * i
          post(color, 0, 0.93 + 0.444 * i, 0, w, 1.16, w, 'wool', 0.039)
          oval(color, 0, 0.364 + 0.444 * i, 0, w * 0.992, 0.14, w * 0.992)
        })
        break
      case 'bloom':
        trunk(0, 1.54)
        for (const s of [-1, 1])
          post(elm, s * 0.19, 1.05, 0, 0.103, 0.86, 0.114, 'wood', 0.6).rotation.z = -s * 0.65
        oval('#cb7c68', -0.38, 1.49, -0.06, 1.04, 0.99, 0.98)
        oval('#ce897d', 0.35, 1.51, 0.04, 1.04, 0.91, 0.96)
        oval('#eba796', -0.05, 1.98, -0.09, 1.09, 1.05, 1.08)
        oval('#f4be9f', -0.11, 1.64, 0.397, 0.86, 0.76, 0.82)
        for (let i = 0; i < 9; i++) {
          const a = (i * 2 * Math.PI) / 9
          oval('#ffe2c0', -0.08 + Math.cos(a) * 0.33, 1.63 + Math.sin(a) * 0.244, 0.66, 0.082, 0.078, 0.08)
        }
        break
      case 'rock':
        oval('#888c86', -0.12, 0.226, 0.006, 1, 0.53, 0.72, 'clay').rotation.y = 0.44
        oval('#c8bca6', 0.34, 0.125, 0.268, 0.5, 0.3, 0.44, 'clay')
        oval('#757e7c', 0.456, 0.084, -0.047, 0.31, 0.18, 0.33, 'clay')
        break
      case 'reed':
        for (let i = 0; i < 9; i++) {
          const a = (2 * Math.PI * i) / 9,
            x = Math.cos(a),
            z = Math.sin(a),
            k = 0.73 + 0.23 * Math.cos(a * 3)
          oval('#7a9958', x * 0.15, k * 0.31, z * 0.15, 0.085, k * 0.63, 0.127).rotation.set(
            z * 0.47,
            0,
            -x * 0.47,
          )
          if (i % 2) continue
          post(pine, x * 0.112, k * 0.5, z * 0.112, 0.027, k, 0.027).rotation.z = -x * 0.151
          oval('#a3713d', x * 0.19, k, z * 0.11, 0.114, 0.29, 0.111).rotation.z = -x * 0.151
        }
        break
      case 'home': {
        box(ivory, 0, 0.43, 0, 1.47, 0.86, 1.17, 'clay')
        const profile = new T.Shape().moveTo(-0.73, 0.78).lineTo(0.73, 0.78).lineTo(0, 1.42).closePath()
        this.part(
          'gable',
          () => new T.ExtrudeGeometry(profile, { depth: 1.139, bevelEnabled: false }),
          ivory,
          0,
          0,
          -0.569,
          1,
          1,
          1,
          'clay',
        )
        for (const s of [-1, 1]) {
          box(red, s * 0.444, 1.118, 0, 1.204, 0.143, 1.49, 'clay').rotation.z = -s * 0.736
          for (let i = 0; i < 7; i++)
            box('#9e422e', s * 0.458, 1.16, i * 0.213 - 0.64, 1.209, 0.063, 0.046, 'clay').rotation.z =
              -s * 0.736
          box(honey, s * 0.736, 0.47, 0, 0.045, 0.343, 0.38, 'brass')
          box(elm, s * 0.756, 0.47, 0, 0.054, 0.043, 0.398)
          box(elm, s * 0.751, 0.47, 0, 0.054, 0.358, 0.044)
        }
        box(oak, -0.278, 0.319, 0.591, 0.346, 0.641, 0.059)
        oval('#edc477', -0.17, 0.32, 0.634, 0.063, 0.062, 0.046, 'brass')
        box(honey, 0.333, 0.476, 0.585, 0.416, 0.339, 0.061, 'brass')
        box(peat, 0.333, 0.476, 0.611, 0.438, 0.042, 0.053)
        box(peat, 0.333, 0.476, 0.611, 0.043, 0.349, 0.053)
        box('#ab6445', 0.487, 1.297, -0.267, 0.221, 0.68, 0.243, 'clay')
        box(peat, 0.487, 1.64, -0.267, 0.26, 0.091, 0.286)
        oval('#b47a44', 0, 1.043, 0.572, 0.213, 0.213, 0.035, 'brass')
        box(oak, -0.279, 0.047, 0.709, 0.525, 0.106, 0.228)
        break
      }
      case 'bridge': {
        const y = (x: number) => 0.051 + 0.32 * (1 - (x / 1.32) ** 2)
        for (let i = -7; i <= 7; i++) {
          const x = i * 0.184
          box(i % 2 ? oak : '#d69965', x, y(x), 0, 0.18, 0.087, 0.961).rotation.z = -0.36 * x
        }
        for (const s of [-1, 1]) {
          for (let i = -2; i <= 2; i++) {
            const x = i * 0.6
            post(elm, x, y(x) + 0.153, s * 0.416, 0.086, 0.61, 0.086)
            oval(honey, x, y(x) + 0.464, s * 0.416, 0.114, 0.121, 0.11, 'brass')
          }
          for (let i = -2; i < 2; i++) {
            const x = (i + 0.5) * 0.6
            box(elm, x, y(x) + 0.371, s * 0.416, 0.675, 0.084, 0.079).rotation.z = -0.36 * x
          }
        }
        break
      }
      case 'tower':
        post('#9b8468', 0, 0.099, 0, 0.93, 0.196, 0.94, 'clay', 0.84)
        for (let i = 0; i < 4; i++) {
          const w = 0.747 - 0.058 * i
          post(i % 2 ? red : ivory, 0, 0.37 + i * 0.369, 0, w, 0.369, w, 'clay', 1 - 0.058 / w)
        }
        post(cobalt, 0, 1.692, 0, 0.78, 0.088, 0.78, 'clay')
        post(honey, 0, 1.909, 0, 0.483, 0.363, 0.483, 'glass')
        oval('#ffd783', 0, 1.909, 0, 0.279, 0.283, 0.278, 'brass')
        post(red, 0, 2.236, 0, 0.738, 0.319, 0.738, 'clay', 0.119)
        for (const s of [-1, 1]) post(ink, s * 0.234, 1.904, 0.047, 0.034, 0.363, 0.034)
        box(peat, 0, 0.368, 0.346, 0.179, 0.386, 0.042)
        break
      case 'bench':
        for (const s of [-1, 1]) {
          for (const t of [-1, 1]) box(elm, s * 0.552, 0.206, t * 0.189, 0.079, 0.416, 0.077)
          box(elm, s * 0.552, 0.623, -0.211, 0.077, 0.59, 0.068).rotation.x = -0.091
        }
        for (let i = -1; i <= 1; i++) box(oak, 0, 0.421, 0.164 * i, 1.38, 0.076, 0.145)
        for (let i = 0; i < 2; i++) box(oak, 0, 0.643 + i * 0.17, -0.226, 1.389, 0.145, 0.062)
        break
      case 'traveler':
        human(0, 1, honey)
        break
      case 'reader':
        human(0, 0.98, pine, true)
        break
      case 'duo':
        human(-0.283, 0.89, red)
        human(0.268, 0.702, cobalt)
        break
      case 'sheep':
      case 'fox': {
        const wool = shape === 'sheep',
          body = wool ? ivory : '#cf663a',
          head = wool ? peat : body
        for (const s of [-1, 1]) {
          for (const t of [-1, 1]) post(peat, s * 0.163, 0.178, t * 0.255, 0.125, 0.346, 0.127)
          if (wool) oval(peat, s * 0.26, 0.723, 0.383, 0.22, 0.119, 0.162).rotation.z = -s * 0.264
          else post(body, s * 0.167, 0.896, 0.37, 0.214, 0.337, 0.166, 'wool', 0.023)
        }
        oval(body, 0, 0.48, 0, 0.647, 0.647, 0.977)
        if (wool)
          for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI) / 6
            oval(
              ivory,
              Math.cos(a) * 0.241,
              0.54 + 0.081 * Math.sin(i * 7),
              Math.sin(a) * 0.334,
              0.289,
              0.391,
              0.29,
            )
          }
        oval(head, 0, 0.664, 0.407, 0.545, 0.537, 0.522)
        face(0, 0.703, 0.405, 0.523)
        oval(wool ? '#93674d' : ivory, 0, 0.59, 0.653, 0.224, 0.164, 0.186)
        oval(ink, 0, 0.617, 0.739, 0.089, 0.068, 0.066, 'clay')
        if (!wool) {
          oval(body, 0.141, 0.593, -0.511, 0.297, 0.334, 0.736).rotation.set(0.574, -0.437, 0.08)
          oval(ivory, 0.296, 0.762, -0.797, 0.214, 0.202, 0.301).rotation.set(0.574, -0.438, 0)
        }
        break
      }
      case 'duck':
        oval(ivory, 0, 0.166, 0, 0.553, 0.386, 0.83, 'clay')
        oval(pine, 0, 0.421, 0.283, 0.374, 0.385, 0.354, 'clay')
        oval(honey, 0, 0.354, 0.481, 0.232, 0.106, 0.236, 'clay')
        face(0, 0.441, 0.275, 0.352)
        for (const s of [-1, 1]) oval('#c9ac88', s * 0.231, 0.217, -0.069, 0.149, 0.188, 0.465, 'clay')
        break
      case 'boat':
        post('#995435', 0, 0.127, 0, 0.825, 0.251, 0.36, 'wood', 1.47)
        post(elm, 0, 0.818, 0, 0.044, 1.314, 0.044)
        for (const s of [-1, 1]) {
          const profile = new T.Shape()
            .moveTo(0.05 * s, 0.36)
            .lineTo(0.523 * s, 0.36)
            .lineTo(0.05 * s, s === 1 ? 1.37 : 1.11)
            .closePath()
          this.part(
            'sail' + s,
            () => new T.ExtrudeGeometry(profile, { depth: 0.019, bevelEnabled: false }),
            s === 1 ? ivory : red,
            0,
            0,
            0,
            1,
            1,
            1,
            'wool',
          )
        }
        break
      case 'lamp':
        post(peat, 0, 0.081, 0, 0.558, 0.166, 0.558)
        post('#f3ac38', 0, 0.429, 0, 0.52, 0.563, 0.52, 'glass')
        oval('#ffdc79', 0, 0.386, 0, 0.295, 0.433, 0.294, 'brass')
        post(peat, 0, 0.788, 0, 0.585, 0.19, 0.583, 'brass', 0.39)
        loop(peat, 0, 0.98, 0, 0.368, 0.387)
        break
      case 'arch':
        for (const s of [-1, 1]) post(oak, s * 0.54, 0.543, 0, 0.127, 1.092, 0.127)
        this.part(
          'arch',
          () => new T.TorusGeometry(0.54, 0.067, 14, 40, Math.PI),
          oak,
          0,
          1.076,
          0,
          1,
          1,
          1,
          'wood',
        )
        for (let i = 0; i < 9; i++) {
          const t = (Math.PI * i) / 8
          oval(
            i % 2 ? ivory : '#df8d80',
            Math.cos(t) * 0.543,
            1.081 + Math.sin(t) * 0.537,
            0.076,
            0.176,
            0.17,
            0.148,
          )
        }
        break
      case 'star': {
        const star = new T.Shape()
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5 + Math.PI * 0.5,
            r = i % 2 ? 0.297 : 0.593
          if (i === 0) star.moveTo(0, r)
          else star.lineTo(Math.cos(a) * r, Math.sin(a) * r)
        }
        star.closePath()
        this.part(
          'star',
          () =>
            new T.ExtrudeGeometry(star, {
              depth: 0.185,
              bevelSegments: 4,
              bevelThickness: 0.044,
              bevelSize: 0.04,
              steps: 1,
            }),
          honey,
          0,
          0.523,
          -0.092,
          1,
          1,
          1,
          'brass',
        )
        break
      }
    }
    // Batch static components per material so adding models does not multiply draw calls.
    const parts = new Map<T.MeshStandardMaterial, T.BufferGeometry[]>()
    const g = new T.Group()
    for (const child of this.group.children as Part[]) {
      child.updateMatrix()
      const geom = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone()
      if (!parts.has(child.material)) parts.set(child.material, [])
      parts.get(child.material)!.push(geom.applyMatrix4(child.matrix))
    }
    for (const [m, pieces] of parts) {
      const part = new T.Mesh(mergeGeometries(pieces), m)
      part.castShadow = !m.transparent
      part.receiveShadow = true
      g.add(part)
      pieces.forEach((p) => p.dispose())
    }
    this.shapes.set(shape, g)
    return g.clone()
  }
  dispose() {
    this.primitives.forEach((g) => g.dispose())
    this.shapes.forEach((g) =>
      g.traverse((c) => {
        if (c instanceof T.Mesh) c.geometry.dispose()
      }),
    )
    this.textures.forEach((t) => t.dispose())
    this.mats.forEach((m) => m.dispose())
  }
}
