import { isGizmoPress } from './gizmo-press'
import * as THREE from 'three'
import type { TextureSlot } from '@/core/project/types'
import type { BrushTip } from '@/geometry/paint/brush-tips'
import type { FillImage, PaintFill } from '@/geometry/paint/paint-fill'
import type { DirtyRect, PaintHit, PaintTarget } from '@/geometry/paint/paint-session'
import { ORIGINAL_MATERIAL } from '../scene/scene-sync'

/** Brush for the next dab, resolved per event (Ctrl = erase). */
export interface PaintBrushState {
  tool: 'brush' | 'eraser' | 'fill' | 'picker'
  radiusPx: number
  /** 0–255 RGB. */
  color: [number, number, number]
  /** 0–1. */
  opacity: number
  hardness: number
  /** Per-vertex strength 0–1 (curvature mask), or none. */
  mask?: Float32Array | null
  /** Image tip (B8.4) and how dabs are laid down; absent = round brush every 10 % of the size. */
  tip?: BrushTip | null
  /** Distance between dabs, share of the diameter. */
  spacing?: number
  /** Degrees. */
  angle?: number
  followStroke?: boolean
  scatter?: number
  sizeJitter?: number
  angleJitter?: number
  opacityJitter?: number
  pressureSize?: boolean
  /** Paint a texture instead of `color` (ADR 0036). */
  texture?: BrushTexture | null
}

/** Texture the brush paints with: repeated without end (pattern) or laid once per click (stamp). */
export interface BrushTexture {
  mode: 'pattern' | 'stamp'
  image: FillImage
  projection: 'triplanar' | 'uv'
  /** Triplanar: object units per tile; UV: tiles across the UV square. */
  scale: number
  /** Degrees. */
  rotation: number
  /** Grey images tinted from the first colour (black) to the second (white). */
  tint: [[number, number, number], [number, number, number]] | null
}

/** What the app hands the viewport while painting (lib/paint/paint-mode). */
export interface PaintBinding {
  nodeId: string
  /** A layer stack (or a single session): what the brush paints on and what is shown. */
  session: PaintTarget
  channel: TextureSlot
  brush: (mods: { shift: boolean; ctrl: boolean }) => PaintBrushState | null
  /** A stroke (or fill) changed the texture. */
  onStroke: () => void
  /** Eyedropper result. */
  onPick: (color: [number, number, number]) => void
}

export interface PaintHost {
  canvas: HTMLCanvasElement
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: () => THREE.Camera
  controls: { enabled: boolean }
  objectFor: (id: string) => THREE.Object3D | undefined
  /** World units per screen pixel at a world point. */
  worldPerPixel: (p: THREE.Vector3) => number
  /** Re-runs the shading mode on the scene (after swapping the real material). */
  reshade: () => void
}

const CHANNEL_PROP: Partial<Record<TextureSlot, 'map' | 'roughnessMap' | 'metalnessMap' | 'emissiveMap'>> = {
  albedo: 'map',
  roughness: 'roughnessMap',
  metallic: 'metalnessMap',
  emission: 'emissiveMap',
}

/**
 * Texture painting in the viewport (B8.2). Shows the painted channel live through a copy of
 * the object's material, turns pointer drags into dabs on the PaintSession and uploads only
 * the changed rectangle each frame (copyTextureToTexture from the CPU buffer).
 */
export class PaintController {
  private binding: PaintBinding | null = null
  private target: THREE.Mesh | null = null
  private saved: THREE.Material | null = null
  private material: THREE.MeshStandardMaterial | null = null
  private gpu: THREE.DataTexture | null = null
  private src: THREE.DataTexture | null = null
  private dirty: DirtyRect | null = null
  private stroke: { last: THREE.Vector3; radius: number; normal: THREE.Vector3; dir: THREE.Vector3 | null; stamped?: boolean } | null = null
  private strokeHappened = false
  private readonly cursor: THREE.Mesh
  private readonly ray = new THREE.Ray()

  constructor(private readonly host: PaintHost) {
    const ring = new THREE.RingGeometry(0.94, 1, 48)
    this.cursor = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }))
    this.cursor.renderOrder = 1000
    this.cursor.visible = false
    this.cursor.userData.formaxHelper = true
    this.cursor.raycast = () => {}
    host.scene.add(this.cursor)
    const c = host.canvas
    c.addEventListener('pointerdown', this.onDown, { capture: true })
    c.addEventListener('pointermove', this.onMove)
    c.addEventListener('pointerup', this.onUp)
    c.addEventListener('pointerleave', this.onLeave)
  }

  get active(): boolean {
    return this.binding !== null
  }

  /** True once after a stroke, so the pointerup is not taken as a selection click. */
  consumeStroke(): boolean {
    const s = this.strokeHappened
    this.strokeHappened = false
    return s
  }

  set(binding: PaintBinding | null): void {
    if (binding === this.binding) return
    this.uninstall()
    this.binding = binding
    if (!binding) return
    const { session, channel } = binding
    const make = () => {
      // Same memory as the shown texels (a Uint8Array view, the type WebGL uploads).
      const view = new Uint8Array(session.display.buffer, session.display.byteOffset, session.display.byteLength)
      const t = new THREE.DataTexture(view, session.width, session.height, THREE.RGBAFormat)
      t.flipY = false // glTF UV convention, like every texture of the document
      t.colorSpace = channel === 'albedo' || channel === 'emission' ? THREE.SRGBColorSpace : THREE.NoColorSpace
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.magFilter = THREE.LinearFilter
      t.minFilter = THREE.LinearFilter
      t.generateMipmaps = false // partial uploads would leave mipmaps stale
      return t
    }
    this.gpu = make()
    this.gpu.needsUpdate = true
    this.src = make()
    this.install()
  }

  /** Puts the painting material on the target (again after the document re-applied it). */
  install(): void {
    const b = this.binding
    if (!b || !this.gpu) return
    const object = this.host.objectFor(b.nodeId)
    const mesh = object instanceof THREE.Mesh ? object : null
    if (!mesh) return
    const current = mesh.userData[ORIGINAL_MATERIAL] as THREE.Material | undefined
    if (mesh === this.target && current === this.material) return
    this.restore()
    this.target = mesh
    this.saved = current ?? (mesh.material as THREE.Material)
    const base = this.saved instanceof THREE.MeshStandardMaterial ? this.saved.clone() : new THREE.MeshStandardMaterial()
    const prop = CHANNEL_PROP[b.channel]
    if (prop) base[prop] = this.gpu
    // Factors the painted map assumes (the commit writes the same ones to the document).
    if (b.channel === 'albedo') base.color.set(0xffffff)
    if (b.channel === 'roughness') base.roughness = 1
    if (b.channel === 'metallic') base.metalness = 1
    if (b.channel === 'emission') {
      base.emissive.set(0xffffff)
      base.emissiveIntensity = Math.max(1, base.emissiveIntensity)
    }
    base.needsUpdate = true
    this.material = base
    mesh.userData[ORIGINAL_MATERIAL] = base
    this.host.reshade()
  }

  /** Gives the target its real material back, unless the document already replaced it. */
  private restore(): void {
    if (this.target && this.material && this.target.userData[ORIGINAL_MATERIAL] === this.material && this.saved) {
      this.target.userData[ORIGINAL_MATERIAL] = this.saved
      this.target.material = this.saved
      this.host.reshade()
    }
    this.material?.dispose()
    this.material = null
    this.target = null
    this.saved = null
  }

  private uninstall(): void {
    this.restore()
    this.gpu?.dispose()
    this.src?.dispose()
    this.gpu = this.src = null
    this.dirty = null
    this.stroke = null
    this.cursor.visible = false
    this.host.controls.enabled = true
  }

  /** The session changed outside a stroke (undo/redo): upload `rect` (or everything). */
  refresh(rect: DirtyRect | null): void {
    const b = this.binding
    if (!b) return
    this.markDirty(rect ?? { x0: 0, y0: 0, x1: b.session.width, y1: b.session.height })
  }

  private markDirty(r: DirtyRect | null): void {
    if (!r) return
    this.dirty = this.dirty ? { x0: Math.min(this.dirty.x0, r.x0), y0: Math.min(this.dirty.y0, r.y0), x1: Math.max(this.dirty.x1, r.x1), y1: Math.max(this.dirty.y1, r.y1) } : r
  }

  /** Render loop: uploads the changed rectangle. */
  flush(): void {
    const d = this.dirty
    if (!d || !this.gpu || !this.src) return
    this.dirty = null
    this.host.renderer.copyTextureToTexture(this.src, this.gpu, new THREE.Box2(new THREE.Vector2(d.x0, d.y0), new THREE.Vector2(d.x1, d.y1)), new THREE.Vector2(d.x0, d.y0))
  }

  // ── Pointer ────────────────────────────────────────────────────────────
  private hit(e: PointerEvent): { local: PaintHit; world: THREE.Vector3; normal: THREE.Vector3 } | null {
    const b = this.binding
    const mesh = this.target
    if (!b || !mesh) return null
    const rect = this.host.canvas.getBoundingClientRect()
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    const rc = new THREE.Raycaster()
    rc.setFromCamera(ndc, this.host.camera())
    mesh.updateWorldMatrix(true, false)
    const inv = mesh.matrixWorld.clone().invert()
    this.ray.copy(rc.ray).applyMatrix4(inv)
    const local = b.session.raycast(this.ray.origin.toArray() as [number, number, number], this.ray.direction.toArray() as [number, number, number])
    if (!local) return null
    const world = new THREE.Vector3(...local.point).applyMatrix4(mesh.matrixWorld)
    const normal = new THREE.Vector3(...local.normal).transformDirection(mesh.matrixWorld)
    return { local, world, normal }
  }

  private scale(): number {
    const e = this.target!.matrixWorld.elements
    return Math.max(Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!), Math.hypot(e[8]!, e[9]!, e[10]!)) || 1
  }

  private brush(e: PointerEvent) {
    const state = this.binding?.brush({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey })
    if (!state) return null
    return state
  }

  private showCursor(h: ReturnType<PaintController['hit']>, radiusWorld: number): void {
    if (!h || radiusWorld <= 0) {
      this.cursor.visible = false
      return
    }
    this.cursor.visible = true
    this.cursor.position.copy(h.world).addScaledVector(h.normal, radiusWorld * 0.01)
    this.cursor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.normal)
    this.cursor.scale.setScalar(radiusWorld)
  }

  /** The pattern fill of a brush texture (none for stamps and plain colour). */
  private patternFill(state: PaintBrushState): PaintFill | undefined {
    const tx = state.texture
    if (!tx || tx.mode !== 'pattern') return undefined
    return { kind: 'pattern', image: tx.image, projection: tx.projection, scale: tx.scale, rotation: (tx.rotation * Math.PI) / 180, tint: tx.tint }
  }

  /** A stamp: the whole image once, where the stroke starts, facing the camera, as big as the brush. */
  private stampDab(e: PointerEvent, center: THREE.Vector3, radius: number, state: PaintBrushState): void {
    const tx = state.texture!
    const { u, v } = this.tipFrame(state)
    const pressure = e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1
    const half = radius * (state.pressureSize ? pressure : 1)
    const fill: PaintFill = { kind: 'stamp', image: tx.image, center: [center.x, center.y, center.z], u: u.toArray() as [number, number, number], v: v.toArray() as [number, number, number], half, tint: tx.tint }
    // Round dab around the square (√2 reaches its corners); the stamp limits it to the image.
    const rect = this.binding!.session.dab({ center: fill.center, radius: half * 1.42, color: state.color, opacity: state.opacity * pressure, hardness: 1, fill, ...(state.mask ? { mask: state.mask } : {}) })
    this.markDirty(rect)
  }

  private dab(e: PointerEvent, center: THREE.Vector3, radius: number, state: PaintBrushState): void {
    if (state.texture?.mode === 'stamp' && state.tool !== 'eraser') {
      // One stamp per click: the rest of the drag does not smear it.
      if (this.stroke?.stamped) return
      if (this.stroke) this.stroke.stamped = true
      this.stampDab(e, center, radius, state)
      return
    }
    const pressure = e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1
    let r = radius * (state.pressureSize ? pressure : 1)
    if (state.sizeJitter) r *= 1 - Math.random() * Math.min(1, state.sizeJitter)
    const opacity = state.opacity * pressure * (state.opacityJitter ? 1 - Math.random() * Math.min(1, state.opacityJitter) : 1)
    let c = center
    let frame: { u: [number, number, number]; v: [number, number, number] } | undefined
    if (state.tip || state.scatter) {
      const { u, v } = this.tipFrame(state)
      if (state.scatter) c = center.clone().addScaledVector(u, (Math.random() * 2 - 1) * state.scatter * radius).addScaledVector(v, (Math.random() * 2 - 1) * state.scatter * radius)
      if (state.tip) frame = { u: u.toArray() as [number, number, number], v: v.toArray() as [number, number, number] }
    }
    const rect = this.binding!.session.dab({
      center: [c.x, c.y, c.z],
      radius: r,
      color: state.color,
      opacity,
      hardness: state.hardness,
      erase: state.tool === 'eraser',
      ...(state.mask ? { mask: state.mask } : {}),
      ...(state.tip && frame ? { tip: state.tip, frame } : {}),
      ...(this.patternFill(state) ? { fill: this.patternFill(state)! } : {}),
    })
    this.markDirty(rect)
  }

  /**
   * Tangent axes of the tip at the stroke's surface point (object space): "up" is the screen's
   * up (or the stroke direction when the tip follows it), turned by the angle and its jitter.
   */
  private tipFrame(state: PaintBrushState): { u: THREE.Vector3; v: THREE.Vector3 } {
    const s = this.stroke!
    const n = s.normal
    const inv = this.target!.matrixWorld.clone().invert()
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.host.camera().quaternion).transformDirection(inv)
    let u = right.addScaledVector(n, -right.dot(n))
    if (u.lengthSq() < 1e-10) u = new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x)
    u.normalize()
    let v = new THREE.Vector3().crossVectors(n, u).normalize()
    let angle = ((state.angle ?? 0) * Math.PI) / 180
    if (state.followStroke && s.dir) angle += Math.atan2(s.dir.dot(v), s.dir.dot(u)) - Math.PI / 2
    if (state.angleJitter) angle += ((Math.random() * 2 - 1) * state.angleJitter * Math.PI) / 180
    if (angle) {
      const cu = u.clone(), cv = v.clone(), ca = Math.cos(angle), sa = Math.sin(angle)
      u = cu.clone().multiplyScalar(ca).addScaledVector(cv, sa)
      v = cv.multiplyScalar(ca).addScaledVector(cu, -sa)
    }
    return { u, v }
  }

  private onDown = (e: PointerEvent) => {
    const b = this.binding
    if (isGizmoPress(e)) return
    if (!b || e.button !== 0 || e.altKey) return // Alt + drag orbits
    const h = this.hit(e)
    if (!h) return
    const state = this.brush(e)
    if (!state) return
    e.stopImmediatePropagation() // no orbit, no box selection
    this.strokeHappened = true
    if (state.tool === 'picker') {
      b.onPick(b.session.sampleUv(h.local.uv[0], h.local.uv[1]))
      return
    }
    if (state.tool === 'fill') {
      this.markDirty(b.session.fill(state.color, state.opacity, this.patternFill(state)))
      b.onStroke()
      return
    }
    this.host.controls.enabled = false
    this.host.canvas.setPointerCapture(e.pointerId)
    const radius = (state.radiusPx * this.host.worldPerPixel(h.world)) / this.scale()
    b.session.beginStroke()
    const local = new THREE.Vector3(...h.local.point)
    this.stroke = { last: local, radius, normal: new THREE.Vector3(...h.local.normal).normalize(), dir: null }
    this.dab(e, local, radius, state)
  }

  private onMove = (e: PointerEvent) => {
    if (!this.binding) return
    const h = this.hit(e)
    const state = h ? this.brush(e) : null
    const radiusWorld = h && state && state.tool !== 'fill' && state.tool !== 'picker' ? state.radiusPx * this.host.worldPerPixel(h.world) : 0
    this.showCursor(h, radiusWorld)
    if (!this.stroke || !h || !state) return
    const p = new THREE.Vector3(...h.local.point)
    // Dabs every `spacing` of the diameter along the path (10 % by default).
    const spacing = Math.max(this.stroke.radius * 2 * Math.max(0.01, state.spacing ?? 0.1), 1e-6)
    const dist = this.stroke.last.distanceTo(p)
    this.stroke.normal.set(...h.local.normal).normalize()
    if (dist > 1e-9) this.stroke.dir = p.clone().sub(this.stroke.last).normalize()
    const steps = Math.min(40, Math.floor(dist / spacing))
    for (let k = 1; k <= steps; k++) this.dab(e, this.stroke.last.clone().lerp(p, (k * spacing) / dist), this.stroke.radius, state)
    if (steps > 0) this.stroke.last.lerp(p, Math.min(1, (steps * spacing) / dist))
  }

  private onUp = (e: PointerEvent) => {
    if (!this.binding || !this.stroke) return
    this.stroke = null
    this.host.controls.enabled = true
    if (this.host.canvas.hasPointerCapture(e.pointerId)) this.host.canvas.releasePointerCapture(e.pointerId)
    this.binding.session.endStroke()
    this.binding.onStroke()
  }

  private onLeave = () => {
    if (!this.stroke) this.cursor.visible = false
  }

  dispose(): void {
    const c = this.host.canvas
    c.removeEventListener('pointerdown', this.onDown, { capture: true })
    c.removeEventListener('pointermove', this.onMove)
    c.removeEventListener('pointerup', this.onUp)
    c.removeEventListener('pointerleave', this.onLeave)
    this.uninstall()
    this.cursor.removeFromParent()
    this.cursor.geometry.dispose()
    ;(this.cursor.material as THREE.Material).dispose()
  }
}
