import { isGizmoPress } from './gizmo-press'
import * as THREE from 'three'
import { TriangleBVH } from '@/geometry/spatial/bvh'
import type { WeightBrush, WeightSession } from '@/geometry/rig/weight-paint'

/** Brush for the next dab, resolved per event (Ctrl = subtract). */
export interface WeightBrushState {
  mode: WeightBrush
  radiusPx: number
  strength: number
  hardness: number
}

/** What the app hands the viewport while weight painting (lib/rig/weight-paint-mode). */
export interface WeightBinding {
  nodeId: string
  session: WeightSession
  /** Joint index (position in the skin's bone list) being painted. */
  bone: () => number
  brush: (mods: { ctrl: boolean }) => WeightBrushState | null
  /** A stroke changed the weights. */
  onStroke: () => void
  /** Shift + click: the bone with the most weight under the cursor. */
  onSample: (bone: number) => void
}

export interface WeightHost {
  canvas: HTMLCanvasElement
  scene: THREE.Scene
  camera: () => THREE.Camera
  controls: { enabled: boolean }
  objectFor: (id: string) => THREE.Object3D | undefined
  worldPerPixel: (p: THREE.Vector3) => number
}

/**
 * Weight painting in the viewport (B11.3). Shows the painted bone's weights as a heat map on the
 * skinned mesh (blue 0 → red 1), turns drags into dabs on the WeightSession and writes the
 * changed vertices straight into the mesh's colour and skin attributes, so the deformation
 * follows the brush live. Rays hit the mesh as it is posed; brushes act in rest space.
 */
export class WeightPaintController {
  private binding: WeightBinding | null = null
  private target: THREE.SkinnedMesh | null = null
  private readonly material = new THREE.MeshLambertMaterial({ toneMapped: false, vertexColors: true })
  private colors: THREE.BufferAttribute | null = null
  private bvh: TriangleBVH | null = null
  private stale = true
  private stroke: { last: THREE.Vector3; radius: number } | null = null
  private strokeHappened = false
  private shownBone = -1
  private readonly cursor: THREE.Mesh
  private readonly host: WeightHost

  constructor(host: WeightHost) {
    this.host = host
    this.cursor = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }))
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

  set(binding: WeightBinding | null): void {
    if (binding === this.binding) return
    this.uninstall()
    this.binding = binding
    this.install()
  }

  /** The pose or the document changed: the ray mesh has to be rebuilt. */
  invalidate(): void {
    this.stale = true
  }

  /** Puts the heat map on the target (again after the document or the shading replaced it). */
  install(): void {
    const b = this.binding
    if (!b) return
    const object = this.host.objectFor(b.nodeId)
    const mesh = object instanceof THREE.SkinnedMesh ? object : null
    if (!mesh) return
    if (mesh !== this.target || mesh.geometry.getAttribute('color') !== this.colors) {
      this.detach()
      this.target = mesh
      const n = mesh.geometry.getAttribute('position').count
      if (n !== b.session.vertexCount) return
      this.colors = new THREE.BufferAttribute(new Float32Array(n * 3), 3)
      mesh.geometry.setAttribute('color', this.colors)
      this.shownBone = -1
      this.stale = true
      this.writeSkin(null)
    }
    mesh.material = this.material
    this.refresh(null)
  }

  /** Weights changed outside a stroke (undo/redo, another bone): repaint `vertices` (or all). */
  refresh(vertices: number[] | null): void {
    const b = this.binding
    if (!b || !this.colors) return
    const bone = b.bone()
    const all = vertices === null || bone !== this.shownBone
    b.session.colors(bone, this.colors.array as Float32Array, all ? undefined : vertices)
    this.shownBone = bone
    this.colors.needsUpdate = true
    if (vertices !== null || all) this.writeSkin(all ? null : vertices)
  }

  /** Copies the session's joints/weights into the mesh's skin attributes. */
  private writeSkin(vertices: number[] | null): void {
    const b = this.binding
    const geo = this.target?.geometry
    if (!b || !geo) return
    const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined
    const sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined
    if (!si || !sw) return
    const { joints, weights } = b.session
    const ji = si.array as Uint16Array, wi = sw.array as Float32Array
    if (vertices === null) {
      ji.set(joints)
      wi.set(weights)
    } else {
      for (const v of vertices) {
        for (let k = 0; k < 4; k++) {
          ji[v * 4 + k] = joints[v * 4 + k]!
          wi[v * 4 + k] = weights[v * 4 + k]!
        }
      }
    }
    si.needsUpdate = true
    sw.needsUpdate = true
  }

  private detach(): void {
    if (this.target && this.colors && this.target.geometry.getAttribute('color') === this.colors) this.target.geometry.deleteAttribute('color')
    this.target = null
    this.colors = null
    this.bvh = null
  }

  private uninstall(): void {
    this.detach()
    this.stroke = null
    this.cursor.visible = false
    this.host.controls.enabled = true
  }

  // ── Rays on the posed mesh ─────────────────────────────────────────────
  private ensureBvh(): TriangleBVH | null {
    const mesh = this.target
    if (!mesh) return null
    if (this.bvh && !this.stale) return this.bvh
    // Bones live elsewhere in the tree: bring every world matrix up to date first.
    this.host.scene.updateMatrixWorld()
    mesh.skeleton.update()
    const n = mesh.geometry.getAttribute('position').count
    const posed = new Float32Array(n * 3)
    const v = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld)
      posed[i * 3] = v.x
      posed[i * 3 + 1] = v.y
      posed[i * 3 + 2] = v.z
    }
    const index = mesh.geometry.getIndex()
    const indices = index ? Uint32Array.from(index.array as ArrayLike<number>) : Uint32Array.from({ length: n }, (_, i) => i)
    this.bvh = new TriangleBVH(posed, indices)
    this.stale = false
    return this.bvh
  }

  private hit(e: PointerEvent): { world: THREE.Vector3; normal: THREE.Vector3; rest: THREE.Vector3; vertex: number } | null {
    const mesh = this.target
    const bvh = mesh ? this.ensureBvh() : null
    if (!mesh || !bvh) return null
    const rect = this.host.canvas.getBoundingClientRect()
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    const rc = new THREE.Raycaster()
    rc.setFromCamera(ndc, this.host.camera())
    const { origin: o, direction: d } = rc.ray
    const h = bvh.raycast(o.x, o.y, o.z, d.x, d.y, d.z, 0, Infinity)
    if (!h) return null
    const ids = [bvh.indices[h.tri * 3]!, bvh.indices[h.tri * 3 + 1]!, bvh.indices[h.tri * 3 + 2]!]
    const bary = [1 - h.u - h.v, h.u, h.v]
    const P = (src: ArrayLike<number>, i: number) => new THREE.Vector3(src[i * 3]!, src[i * 3 + 1]!, src[i * 3 + 2]!)
    const a = P(bvh.positions, ids[0]!), b = P(bvh.positions, ids[1]!), c = P(bvh.positions, ids[2]!)
    const normal = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize()
    if (normal.dot(d) > 0) normal.negate()
    const restPos = mesh.geometry.getAttribute('position').array
    const rest = new THREE.Vector3()
    ids.forEach((id, k) => rest.addScaledVector(P(restPos, id), bary[k]!))
    const vertex = ids[bary.indexOf(Math.max(...bary))]!
    return { world: o.clone().addScaledVector(d, h.t), normal, rest, vertex }
  }

  private scale(): number {
    const e = this.target!.matrixWorld.elements
    return Math.max(Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!), Math.hypot(e[8]!, e[9]!, e[10]!)) || 1
  }

  private showCursor(h: ReturnType<WeightPaintController['hit']>, radiusWorld: number): void {
    if (!h || radiusWorld <= 0) {
      this.cursor.visible = false
      return
    }
    this.cursor.visible = true
    this.cursor.position.copy(h.world).addScaledVector(h.normal, radiusWorld * 0.01)
    this.cursor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.normal)
    this.cursor.scale.setScalar(radiusWorld)
  }

  private dab(e: PointerEvent, center: THREE.Vector3, radius: number, state: WeightBrushState): void {
    const b = this.binding!
    const pressure = e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1
    const changed = b.session.dab({ center: [center.x, center.y, center.z], radius, bone: b.bone(), strength: state.strength * pressure, mode: state.mode, hardness: state.hardness })
    if (changed.length) this.refresh(changed)
  }

  private onDown = (e: PointerEvent) => {
    const b = this.binding
    if (isGizmoPress(e)) return
    if (!b || e.button !== 0 || e.altKey) return // Alt + drag orbits
    const h = this.hit(e)
    if (!h) return
    e.stopImmediatePropagation() // no orbit, no box selection, no picking
    this.strokeHappened = true
    if (e.shiftKey) {
      b.onSample(b.session.strongest(h.vertex))
      return
    }
    const state = b.brush({ ctrl: e.ctrlKey || e.metaKey })
    if (!state) return
    this.host.controls.enabled = false
    this.host.canvas.setPointerCapture(e.pointerId)
    const radius = (state.radiusPx * this.host.worldPerPixel(h.world)) / this.scale()
    b.session.beginStroke()
    this.stroke = { last: h.rest.clone(), radius }
    this.dab(e, h.rest, radius, state)
  }

  private onMove = (e: PointerEvent) => {
    const b = this.binding
    if (!b) return
    const h = this.hit(e)
    const state = h ? b.brush({ ctrl: e.ctrlKey || e.metaKey }) : null
    this.showCursor(h, h && state ? state.radiusPx * this.host.worldPerPixel(h.world) : 0)
    if (!this.stroke || !h || !state) return
    const spacing = Math.max(this.stroke.radius * 0.25, 1e-6)
    const dist = this.stroke.last.distanceTo(h.rest)
    const steps = Math.min(40, Math.floor(dist / spacing))
    for (let k = 1; k <= steps; k++) this.dab(e, this.stroke.last.clone().lerp(h.rest, (k * spacing) / dist), this.stroke.radius, state)
    if (steps > 0) this.stroke.last.lerp(h.rest, Math.min(1, (steps * spacing) / dist))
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
    this.material.dispose()
    this.cursor.removeFromParent()
    this.cursor.geometry.dispose()
    ;(this.cursor.material as THREE.Material).dispose()
  }
}
