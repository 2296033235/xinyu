import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { Atelier } from './sand-models'
import {
  at,
  catalogue,
  clamp,
  names,
  nx,
  nz,
  point,
  sculpt,
  type Piece,
  type Point,
  type SandState,
  type Shape,
} from './sand-state'

export interface ViewState {
  state: SandState
  selected: number | null
  moving: boolean
  marker: Point | null
  radius: number
}
type Hit = { p: Point | null; id: number | null }
export interface Studio {
  draw: (s: ViewState) => void
  hit: (clientX: number, clientY: number) => Hit
  camera: (turn: number, tilt: number, zoom: number, reset?: boolean) => void
  resize: () => void
  dispose: () => void
}
export type Thumbs = Partial<Record<Shape, string>>
const radians = Math.PI / 180
const initial = { turn: 12, tilt: 36, zoom: 1 }
const thumbnails: Thumbs = {}
function location(canvas: HTMLCanvasElement, x: number, y: number) {
  const rect = canvas.getBoundingClientRect()
  return [(x - rect.left) / rect.width, (y - rect.top) / rect.height]
}
function illumination(scene: T.Scene, shadow: boolean) {
  const key = new T.DirectionalLight(0xfff1d5, 2.38)
  key.position.set(-6, 10, 5)
  key.castShadow = shadow
  if (shadow) {
    key.shadow.mapSize.set(1536, 1536)
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.8, far: 23 })
    key.shadow.bias = -0.0003
    key.shadow.normalBias = 0.022
    key.shadow.radius = 3
  }
  const edge = new T.DirectionalLight(0xfffbeb, 1.08)
  edge.position.set(3, 4, -5)
  scene.add(key, edge, new T.HemisphereLight(0xfffefa, 0xf3deb6, 1.56))
  return key
}
function contactTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 64)
  g.addColorStop(0, '#271d11a6')
  g.addColorStop(0.45, '#271d1159')
  g.addColorStop(1, '#271d1100')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new T.CanvasTexture(c)
}
// Build catalogue previews once per page lifetime with the very same scene geometry.
function prepareThumbnails(renderer: T.WebGLRenderer, craft: Atelier) {
  if (Object.keys(thumbnails).length) return
  renderer.setSize(144, 144, false)
  const sc = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 35)
  illumination(sc, false)
  for (const [, shape] of catalogue) {
    const model = craft.make(shape)
    sc.add(model)
    const b = new T.Box3().setFromObject(model),
      c = b.getCenter(new T.Vector3()),
      size = b.getSize(new T.Vector3())
    cam.position.set(3.6, 4.5, 9.3).add(c)
    cam.lookAt(c)
    cam.zoom = 1.65 / Math.max(size.x + 0.3 * size.z, size.y + 0.29 * size.z)
    cam.updateProjectionMatrix()
    renderer.render(sc, cam)
    thumbnails[shape] = renderer.domElement.toDataURL('image/png')
    sc.remove(model)
  }
}

export function createStudio(canvas: HTMLCanvasElement, ready: (thumbs: Thumbs) => void): Studio {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  const craft = new Atelier()
  prepareThumbnails(renderer, craft)
  ready(thumbnails)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const sc = new T.Scene(),
    cam = new T.OrthographicCamera(-8, 8, 6, -6, 0.1, 100)
  const key = illumination(sc, true)
  const tray = new T.Group()
  const edge = craft.material('#ba7748', 'wood'),
    lip = craft.material('#e5ad75', 'wood')
  function board(x: number, y: number, z: number, w: number, h: number, d: number, mat: T.Material) {
    const part = new T.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.072), mat)
    part.position.set(x, y, z)
    part.castShadow = true
    part.receiveShadow = true
    tray.add(part)
  }
  board(0, -0.313, 0, 12.34, 0.175, 8.34, edge)
  board(0, -0.399, 0, 11.93, 0.166, 7.93, edge)
  for (const s of [-1, 1]) {
    board(0, -0.036, s * 4.079, 12.375, 0.633, 0.201, edge)
    board(s * 6.079, -0.036, 0, 0.201, 0.633, 8.031, edge)
    board(0, 0.274, s * 4.079, 12.375, 0.109, 0.214, lip)
    board(s * 6.079, 0.274, 0, 0.216, 0.109, 8.076, lip)
  }
  const ground = new T.Mesh(
    new T.PlaneGeometry(76, 76).rotateX(-Math.PI / 2),
    new T.ShadowMaterial({ opacity: 0.193 }),
  )
  ground.position.y = -0.501
  ground.receiveShadow = true
  const landscape = new T.PlaneGeometry(12, 8, nx, nz).rotateX(-Math.PI / 2)
  const tint = craft.material('#efd29b', 'sand')
  tint.vertexColors = true
  const color = new T.BufferAttribute(new Float32Array((nx + 1) * (nz + 1) * 3), 3)
  landscape.setAttribute('color', color)
  const sand = new T.Mesh(landscape, tint)
  const stream = new T.Mesh(
    new T.PlaneGeometry(12, 8).rotateX(-Math.PI / 2),
    craft.material('#7bc5c6', 'water'),
  )
  sand.receiveShadow = stream.receiveShadow = true
  sc.add(ground, tray, sand, stream)
  const contact = contactTexture()
  const shadowMat = new T.MeshBasicMaterial({
    map: contact,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  })
  const contactGeometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const outline = new T.Mesh(
    new T.RingGeometry(0.949, 1, 64).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      color: '#fffef0',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: 0.93,
    }),
  )
  outline.visible = false
  outline.renderOrder = 4
  sc.add(outline)
  const area = new T.Mesh(
    new T.RingGeometry(0.915, 1, 64).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      color: '#196456',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: 0.75,
    }),
  )
  area.visible = false
  area.renderOrder = 4
  sc.add(area)
  const active = new Map<
    number,
    {
      shape: Shape
      model: T.Group
      contact: T.Mesh
      size: number
      birth: number
      base: number
      scale: number
    }
  >()
  let height = sculpt([]),
    lastStrokes = '',
    frame = 0,
    aspect = 1,
    first = true,
    lastSelection: number | null = null,
    dragging = false
  const angles = { ...initial },
    reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  const ray = new T.Raycaster(),
    ndc = new T.Vector2()
  function positionCamera() {
    const turn = angles.turn * radians,
      tilt = angles.tilt * radians
    const x = Math.sin(turn),
      z = Math.cos(turn)
    const w = Math.abs(z) * 12.48 + Math.abs(x) * 8.48
    const d = Math.abs(x) * 12.48 + Math.abs(z) * 8.48
    const h = Math.sin(tilt) * d + Math.cos(tilt) * 2.53
    const half = (Math.max(w / aspect, h) * 0.56) / angles.zoom
    Object.assign(cam, { top: half, bottom: -half, left: -aspect * half, right: aspect * half })
    const y = 0.77
    cam.position.set(x * 24 * Math.cos(tilt), y + 24 * Math.sin(tilt), z * 24 * Math.cos(tilt))
    cam.lookAt(0, y, 0)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }
  function paint() {
    frame = 0
    const t = performance.now()
    let animate = false
    for (const item of active.values()) {
      if (!item.birth) continue
      const phase = reduce.matches ? 1 : clamp((t - item.birth) / 440, 0, 1)
      const lift = Math.pow(Math.max(0, 1 - phase * 2.15), 2) * 0.71
      const pulse = phase < 0.43 ? 0 : Math.sin((phase - 0.43) * 11) * Math.exp((0.43 - phase) * 6)
      item.model.position.y = item.base + lift
      const r = item.scale
      item.model.scale.set(r * (1 + 0.09 * pulse), r * (1 - 0.12 * pulse), r * (1 + 0.09 * pulse))
      if (phase === 1) {
        item.birth = 0
        item.model.scale.setScalar(r)
      } else animate = true
    }
    renderer.render(sc, cam)
    if (animate) invalidate()
  }
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(paint)
  }
  function syncModel(p: Piece, view: ViewState) {
    let item = active.get(p.id)
    if (!item || item.shape !== p.shape) {
      if (item) sc.remove(item.model, item.contact)
      const model = craft.make(p.shape)
      model.traverse((child) => {
        child.userData.id = p.id
      })
      const bounds = new T.Box3().setFromObject(model).getSize(new T.Vector3())
      item = {
        shape: p.shape,
        model,
        contact: new T.Mesh(contactGeometry, shadowMat),
        size: Math.max(0.77, bounds.x, bounds.z),
        birth: first ? 0 : performance.now(),
        base: 0,
        scale: p.scale,
      }
      active.set(p.id, item)
      sc.add(model, item.contact)
    }
    const selected = view.selected === p.id
    const lifting = selected && view.moving
    if (lifting) item.birth = 0
    if (selected && !view.moving && dragging && lastSelection === p.id) item.birth = performance.now() - 85
    item.scale = p.scale
    item.base = at(height, p.x, p.z)
    item.model.position.set(p.x, item.base + (lifting ? 0.37 : 0), p.z)
    item.model.rotation.y = p.angle * radians
    item.model.scale.setScalar(p.scale)
    item.contact.position.set(p.x, item.base + 0.009, p.z)
    item.contact.scale.setScalar(p.scale * item.size * (lifting ? 1.8 : 1.51))
    if (selected) {
      outline.visible = true
      outline.position.set(p.x, item.base + 0.028, p.z)
      outline.scale.setScalar(p.scale * item.size * 0.632)
    }
  }
  return {
    draw(view) {
      const tag = JSON.stringify(view.state.strokes)
      if (tag !== lastStrokes) {
        lastStrokes = tag
        height = sculpt(view.state.strokes)
        for (let i = 0; i < height.length; i++) {
          const h = height[i],
            shore = clamp((h - 0.012) * 9, 0, 1),
            t = clamp(h * 0.16, 0, 1)
          landscape.attributes.position.setY(i, h)
          color.setXYZ(
            i,
            0.81 + 0.19 * shore - 0.28 * t,
            0.81 + 0.19 * shore - 0.1 * t,
            0.79 + 0.21 * shore + 0.26 * t,
          )
        }
        landscape.attributes.position.needsUpdate = true
        color.needsUpdate = true
        landscape.computeVertexNormals()
        landscape.computeBoundingSphere()
      }
      outline.visible = false
      for (const [id, item] of active)
        if (!view.state.pieces.some((p) => p.id === id)) {
          sc.remove(item.model, item.contact)
          active.delete(id)
        }
      view.state.pieces.forEach((p) => syncModel(p, view))
      first = false
      lastSelection = view.selected
      dragging = view.moving
      area.visible = !!view.marker
      if (view.marker) {
        const [x, z] = view.marker
        area.position.set(x, at(height, x, z) + 0.028, z)
        area.scale.setScalar(view.radius)
      }
      invalidate()
    },
    hit(clientX, clientY) {
      const [x, y] = location(canvas, clientX, clientY)
      ndc.set(x * 2 - 1, 1 - y * 2)
      ray.setFromCamera(ndc, cam)
      const item = ray.intersectObjects(
        Array.from(active.values(), (q) => q.model),
        true,
      )[0]
      const mark = ray.intersectObjects<T.Mesh>([sand, stream], false)[0]?.point
      return { p: mark ? point(mark.x, mark.z) : null, id: item?.object.userData.id ?? null }
    },
    camera(turn, tilt, zoom, reset) {
      if (reset) Object.assign(angles, initial)
      else {
        angles.turn = (angles.turn + turn) % 360
        angles.tilt = clamp(angles.tilt + tilt, 21, 86)
        angles.zoom = clamp(angles.zoom * zoom, 0.71, 2.31)
      }
      positionCamera()
      invalidate()
    },
    resize() {
      const w = canvas.clientWidth || 1,
        h = canvas.clientHeight || 1
      aspect = w / h
      renderer.setSize(w, h, false)
      positionCamera()
      invalidate()
    },
    dispose() {
      cancelAnimationFrame(frame)
      active.forEach((item) => sc.remove(item.model, item.contact))
      sc.traverse((m) => {
        if (m instanceof T.Mesh) {
          m.geometry.dispose()
          m.material.dispose()
        }
      })
      contact.dispose()
      craft.dispose()
      key.shadow.dispose()
      renderer.dispose()
    },
  }
}

/** Fallback for unsupported or lost WebGL contexts. Editable top projection, same document. */
export function createPlan(canvas: HTMLCanvasElement): Studio {
  const ctx = canvas.getContext('2d')!
  let view: ViewState | null = null,
    w = 0,
    h = 0,
    s = 1,
    zoom = 1
  function paint() {
    if (!view || !w || !h) return
    ctx.clearRect(0, 0, w, h)
    s = Math.min(w / 13.5, h / 9.4) * zoom
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.fillStyle = '#b78456'
    ctx.fillRect(-6.15 * s, -4.15 * s, 12.3 * s, 8.3 * s)
    const heights = sculpt(view.state.strokes)
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const y = heights[j * (nx + 1) + i]
        ctx.fillStyle = y <= 0 ? '#78bbb7' : 'hsl(40 58% ' + (78 - y * 18) + '%)'
        ctx.fillRect((i / 8 - 6) * s, (j / 8 - 4) * s, s / 8 + 1, s / 8 + 1)
      }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const p of view.state.pieces) {
      ctx.save()
      ctx.translate(p.x * s, p.z * s)
      ctx.rotate(-p.angle * radians)
      const r = p.scale * s * 0.58
      ctx.fillStyle = p.id === view.selected ? '#17695e' : '#fffcf2'
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, 2 * Math.PI)
      ctx.fill()
      ctx.fillStyle = p.id === view.selected ? 'white' : '#24382b'
      ctx.font = 'bold ' + clamp(r * 0.71, 9, 17) + 'px sans-serif'
      ctx.fillText(names[p.shape], 0, 0)
      ctx.restore()
    }
    if (view.marker) {
      ctx.beginPath()
      ctx.strokeStyle = '#17695e'
      ctx.arc(view.marker[0] * s, view.marker[1] * s, view.radius * s, 0, 2 * Math.PI)
      ctx.stroke()
    }
    ctx.restore()
  }
  return {
    draw(v) {
      view = v
      paint()
    },
    resize() {
      w = canvas.width = canvas.clientWidth
      h = canvas.height = canvas.clientHeight
      paint()
    },
    hit(clientX, clientY) {
      const [u, v] = location(canvas, clientX, clientY)
      const x = ((u - 0.5) * w) / s,
        z = ((v - 0.5) * h) / s
      const item = view?.state.pieces
        .slice()
        .reverse()
        .find((p) => Math.hypot(x - p.x, z - p.z) < 0.58 * p.scale)
      return { p: Math.abs(x) <= 6 && Math.abs(z) <= 4 ? point(x, z) : null, id: item?.id ?? null }
    },
    camera(_a, _b, r, reset) {
      zoom = reset ? 1 : clamp(zoom * r, 0.71, 2.31)
      paint()
    },
    dispose() {
      view = null
    },
  }
}
