import { isGizmoPress } from './gizmo-press'
import * as THREE from 'three'
import { borderEdges } from '@/geometry/retopo/retopo'
import { TriangleBVH } from '@/geometry/spatial/bvh'

export type RetopoTool = 'drawQuads' | 'strip' | 'relax' | 'snapToSurface' | 'tweak'

/** A click resolved on the reference: point and normal in the reference's local space. */
export interface RetopoClick {
  point: [number, number, number] | null
  normal: [number, number, number] | null
  /** Retopo vertex within a few pixels of the cursor (clicks snap to it). */
  vertex: number | null
  /** Brush radius in local units (relax). */
  radius: number
}

/** What the app hands the viewport in the Retopology workspace (lib/retopo/retopo-mode). */
export interface RetopoBinding {
  refNodeId: string
  refPositions: Float32Array
  refIndices: Uint32Array
  /** The low-poly mesh being built (same local space as the reference), or null. */
  retopo: { positions: Float32Array; indices: Uint32Array } | null
  /** Corners clicked for the next face (local positions). */
  pending: [number, number, number][]
  tool: () => RetopoTool | null
  /** Draw the new mesh over the reference (x-ray). */
  xray: boolean
  radiusPx: () => number
  onClick: (click: RetopoClick, mods: { shift: boolean; ctrl: boolean }) => void
  /** "Move vertex": a vertex was dragged to a point on the reference (local space). */
  onMove: (vertex: number, point: [number, number, number], normal: [number, number, number]) => void
  /** "Quad strip": border edge (a, b) was dragged by `delta` (local space). */
  onStrip: (a: number, b: number, delta: [number, number, number]) => void
}

export interface RetopoHost {
  canvas: HTMLCanvasElement
  camera: () => THREE.Camera
  objectFor: (id: string) => THREE.Object3D | undefined
  worldPerPixel: (p: THREE.Vector3) => number
}

const SNAP_PX = 12

/**
 * Manual retopology in the viewport (B10.3): shows the new mesh's wireframe over the reference,
 * the corners clicked so far and their outline, and turns clicks (not drags) into surface hits
 * that snap to existing vertices.
 */
export class RetopoController {
  private binding: RetopoBinding | null = null
  private bvh: TriangleBVH | null = null
  private readonly group = new THREE.Group()
  private readonly wire: THREE.LineSegments
  private readonly fill: THREE.Mesh
  private readonly points: THREE.Points
  private readonly outline: THREE.Line
  private down: { x: number; y: number } | null = null
  /** Vertex being dragged with "Move vertex" (live positions shown before the commit). */
  private dragging: { vertex: number; positions: Float32Array; last: { point: [number, number, number]; normal: [number, number, number] } | null } | null = null
  /** Border edge being dragged with "Quad strip". */
  private stripping: { a: number; b: number; mid: THREE.Vector3; delta: [number, number, number] | null } | null = null
  private clicked = false
  private readonly host: RetopoHost

  constructor(host: RetopoHost) {
    this.host = host
    this.group.userData.formaxHelper = true
    this.group.matrixAutoUpdate = false
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ toneMapped: false, color: 0x7cf0c8, depthTest: false, transparent: true, opacity: 0.9 }))
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x7cf0c8, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }))
    this.points = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ toneMapped: false, color: 0xffd166, size: 8, sizeAttenuation: false, depthTest: false }))
    this.outline = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ toneMapped: false, color: 0xffd166, depthTest: false }))
    for (const o of [this.fill, this.wire, this.outline, this.points]) {
      o.renderOrder = 997
      o.raycast = () => {}
      o.userData.formaxHelper = true
      this.group.add(o)
    }
    host.canvas.addEventListener('pointerdown', this.onDown, { capture: true })
    host.canvas.addEventListener('pointerup', this.onUp, { capture: true })
    host.canvas.addEventListener('pointermove', this.onMoveEvent)
  }

  get active(): boolean {
    return this.binding !== null
  }

  consumeClick(): boolean {
    const c = this.clicked
    this.clicked = false
    return c
  }

  set(binding: RetopoBinding | null): void {
    const sameRef = binding && this.binding && binding.refPositions === this.binding.refPositions && binding.refIndices === this.binding.refIndices
    this.binding = binding
    if (!sameRef) this.bvh = binding ? new TriangleBVH(binding.refPositions, binding.refIndices) : null
    this.drawMesh(binding?.retopo ?? null)
    const pend = binding?.pending ?? []
    const pts = new THREE.BufferGeometry()
    pts.setAttribute('position', new THREE.Float32BufferAttribute(pend.flat(), 3))
    this.points.geometry.dispose()
    this.points.geometry = pts
    const line = new THREE.BufferGeometry()
    line.setAttribute('position', new THREE.Float32BufferAttribute(pend.length > 1 ? [...pend.flat(), ...(pend.length > 2 ? pend[0]! : [])] : [], 3))
    this.outline.geometry.dispose()
    this.outline.geometry = line
    const depth = binding?.xray ?? true
    ;(this.wire.material as THREE.LineBasicMaterial).depthTest = !depth
    ;(this.fill.material as THREE.MeshBasicMaterial).depthTest = !depth
    this.install()
  }

  /** Wireframe and translucent fill of the new mesh. */
  private drawMesh(r: { positions: Float32Array; indices: Uint32Array } | null): void {
    const wire = new THREE.BufferGeometry()
    const fill = new THREE.BufferGeometry()
    if (r && r.indices.length) {
      const seg: number[] = []
      const seen = new Set<string>()
      for (let t = 0; t < r.indices.length; t += 3) {
        for (let k = 0; k < 3; k++) {
          const a = r.indices[t + k]!, b = r.indices[t + ((k + 1) % 3)]!
          const key = a < b ? `${a}_${b}` : `${b}_${a}`
          if (seen.has(key)) continue
          seen.add(key)
          seg.push(...r.positions.subarray(a * 3, a * 3 + 3), ...r.positions.subarray(b * 3, b * 3 + 3))
        }
      }
      wire.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3))
      fill.setAttribute('position', new THREE.BufferAttribute(r.positions, 3))
      fill.setIndex(new THREE.BufferAttribute(r.indices, 1))
    }
    this.wire.geometry.dispose()
    this.wire.geometry = wire
    this.fill.geometry.dispose()
    this.fill.geometry = fill
  }

  install(): void {
    const b = this.binding
    const target = b ? this.host.objectFor(b.refNodeId) : undefined
    if (!b || !target) {
      this.group.removeFromParent()
      return
    }
    if (this.group.parent !== target) target.add(this.group)
    this.group.matrix.identity()
  }

  /** `snap`: look for a retopo vertex under the cursor (off while dragging one). */
  private resolve(e: PointerEvent, snap = true): RetopoClick | null {
    const b = this.binding
    const target = b ? this.host.objectFor(b.refNodeId) : undefined
    if (!b || !target || !this.bvh) return null
    const rect = this.host.canvas.getBoundingClientRect()
    const px = e.clientX - rect.left, py = e.clientY - rect.top
    const ndc = new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1)
    const camera = this.host.camera()
    const rc = new THREE.Raycaster()
    rc.setFromCamera(ndc, camera)
    target.updateWorldMatrix(true, false)
    const inv = target.matrixWorld.clone().invert()
    const ray = rc.ray.clone().applyMatrix4(inv)
    const h = this.bvh.raycast(ray.origin.x, ray.origin.y, ray.origin.z, ray.direction.x, ray.direction.y, ray.direction.z, 0, Infinity)
    let point: [number, number, number] | null = null
    let normal: [number, number, number] | null = null
    let world = rc.ray.origin.clone()
    if (h) {
      const p = b.refPositions, idx = b.refIndices
      const P = (i: number) => new THREE.Vector3(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)
      const a = P(idx[h.tri * 3]!), bb = P(idx[h.tri * 3 + 1]!), c = P(idx[h.tri * 3 + 2]!)
      const q = ray.origin.clone().addScaledVector(ray.direction, h.t)
      const n = new THREE.Vector3().crossVectors(bb.clone().sub(a), c.clone().sub(a)).normalize()
      if (n.dot(ray.direction) > 0) n.negate()
      point = q.toArray() as [number, number, number]
      normal = n.toArray() as [number, number, number]
      world = q.clone().applyMatrix4(target.matrixWorld)
    }
    // Snap to a retopo vertex near the cursor on screen.
    let vertex: number | null = null
    const r = snap ? b.retopo : null
    if (r) {
      let best = SNAP_PX
      const v = new THREE.Vector3()
      for (let i = 0; i < r.positions.length / 3; i++) {
        v.set(r.positions[i * 3]!, r.positions[i * 3 + 1]!, r.positions[i * 3 + 2]!).applyMatrix4(target.matrixWorld).project(camera)
        if (v.z > 1) continue
        const d = Math.hypot(((v.x + 1) / 2) * rect.width - px, ((1 - v.y) / 2) * rect.height - py)
        if (d < best) {
          best = d
          vertex = i
        }
      }
    }
    if (!point && vertex === null) return null
    const scale = target.matrixWorld.getMaxScaleOnAxis() || 1
    return { point, normal, vertex, radius: (b.radiusPx() * this.host.worldPerPixel(world)) / scale }
  }

  private onDown = (e: PointerEvent) => {
    if (isGizmoPress(e)) {
      this.down = null
      return
    }
    this.down = e.button === 0 && !e.altKey && this.binding?.tool() ? { x: e.clientX, y: e.clientY } : null
    const b = this.binding
    if (this.down && b?.retopo && b.tool() === 'strip') {
      const edge = this.edgeUnder(e)
      if (!edge) return
      e.stopImmediatePropagation()
      this.host.canvas.setPointerCapture?.(e.pointerId)
      const p = b.retopo.positions
      const mid = new THREE.Vector3(
        (p[edge[0] * 3]! + p[edge[1] * 3]!) / 2,
        (p[edge[0] * 3 + 1]! + p[edge[1] * 3 + 1]!) / 2,
        (p[edge[0] * 3 + 2]! + p[edge[1] * 3 + 2]!) / 2,
      )
      this.stripping = { a: edge[0], b: edge[1], mid, delta: null }
      return
    }
    if (!this.down || !b?.retopo || b.tool() !== 'tweak') return
    const hit = this.resolve(e)
    if (hit?.vertex == null) return
    // Grab the vertex: no orbit while dragging it.
    e.stopImmediatePropagation()
    this.host.canvas.setPointerCapture?.(e.pointerId)
    this.dragging = { vertex: hit.vertex, positions: Float32Array.from(b.retopo.positions), last: null }
  }

  private onMoveEvent = (e: PointerEvent) => {
    const st = this.stripping
    if (st && this.binding?.retopo) {
      const hit = this.resolve(e, false)
      if (!hit?.point) return
      st.delta = [hit.point[0] - st.mid.x, hit.point[1] - st.mid.y, hit.point[2] - st.mid.z]
      const p = this.binding.retopo.positions
      const A = [p[st.a * 3]!, p[st.a * 3 + 1]!, p[st.a * 3 + 2]!]
      const B = [p[st.b * 3]!, p[st.b * 3 + 1]!, p[st.b * 3 + 2]!]
      const d = st.delta
      const quad = [...A, ...B, B[0]! + d[0], B[1]! + d[1], B[2]! + d[2], A[0]! + d[0], A[1]! + d[1], A[2]! + d[2], ...A]
      const line = new THREE.BufferGeometry()
      line.setAttribute('position', new THREE.Float32BufferAttribute(quad, 3))
      this.outline.geometry.dispose()
      this.outline.geometry = line
      return
    }
    const d = this.dragging
    const b = this.binding
    if (!d || !b?.retopo) return
    const hit = this.resolve(e, false)
    if (!hit?.point || !hit.normal) return
    d.last = { point: hit.point, normal: hit.normal }
    d.positions.set(hit.point, d.vertex * 3)
    this.drawMesh({ positions: d.positions, indices: b.retopo.indices })
  }

  private onUp = (e: PointerEvent) => {
    const st = this.stripping
    if (st) {
      this.stripping = null
      this.down = null
      this.clicked = true
      if (this.host.canvas.hasPointerCapture?.(e.pointerId)) this.host.canvas.releasePointerCapture(e.pointerId)
      if (st.delta) this.binding?.onStrip(st.a, st.b, st.delta)
      return
    }
    const drag = this.dragging
    if (drag) {
      this.dragging = null
      this.down = null
      this.clicked = true
      if (this.host.canvas.hasPointerCapture?.(e.pointerId)) this.host.canvas.releasePointerCapture(e.pointerId)
      if (drag.last) this.binding?.onMove(drag.vertex, drag.last.point, drag.last.normal)
      else this.drawMesh(this.binding?.retopo ?? null)
      return
    }
    const d = this.down
    this.down = null
    const b = this.binding
    if (!d || !b || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return
    const click = this.resolve(e)
    if (!click) return
    this.clicked = true
    b.onClick(click, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey })
  }

  /** Open-border edge of the new mesh nearest the cursor on screen (within SNAP_PX). */
  private edgeUnder(e: PointerEvent): [number, number] | null {
    const b = this.binding
    const target = b ? this.host.objectFor(b.refNodeId) : undefined
    if (!b?.retopo || !target) return null
    const rect = this.host.canvas.getBoundingClientRect()
    const px = e.clientX - rect.left, py = e.clientY - rect.top
    const camera = this.host.camera()
    target.updateWorldMatrix(true, false)
    const r = b.retopo
    const screen = (i: number): [number, number] | null => {
      const v = new THREE.Vector3(r.positions[i * 3]!, r.positions[i * 3 + 1]!, r.positions[i * 3 + 2]!).applyMatrix4(target.matrixWorld).project(camera)
      return v.z > 1 ? null : [((v.x + 1) / 2) * rect.width, ((1 - v.y) / 2) * rect.height]
    }
    let best: [number, number] | null = null
    let bestD = SNAP_PX
    for (const [a, c] of borderEdges(r)) {
      const sa = screen(a), sc = screen(c)
      if (!sa || !sc) continue
      const dx = sc[0] - sa[0], dy = sc[1] - sa[1]
      const t = Math.max(0, Math.min(1, ((px - sa[0]) * dx + (py - sa[1]) * dy) / (dx * dx + dy * dy || 1)))
      const d = Math.hypot(sa[0] + dx * t - px, sa[1] + dy * t - py)
      if (d < bestD) {
        bestD = d
        best = [a, c]
      }
    }
    return best
  }

  dispose(): void {
    this.host.canvas.removeEventListener('pointerdown', this.onDown, { capture: true })
    this.host.canvas.removeEventListener('pointerup', this.onUp, { capture: true })
    this.host.canvas.removeEventListener('pointermove', this.onMoveEvent)
    this.group.removeFromParent()
    for (const o of [this.wire, this.fill, this.points, this.outline]) {
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
    }
  }
}
