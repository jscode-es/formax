import { isGizmoPress } from './gizmo-press'
import * as THREE from 'three'
import { TriangleBVH } from '@/geometry/spatial/bvh'

/** What a click on the mesh hit: the nearest edge (vertex indices) and the nearest vertex. */
export interface SeamHit {
  a: number
  b: number
  vertex: number
}

/** What the app hands the viewport in UV & textures (lib/uv/seam-mode). */
export interface SeamBinding {
  nodeId: string
  /** Base mesh (rest space): clicks are resolved on it, whatever modifiers show. */
  positions: Float32Array
  indices: Uint32Array
  /** Seam edges as local positions, 6 floats per edge. */
  segments: Float32Array
  /** Marking is on (the "Mark seam" tool): clicks go to onClick instead of selecting. */
  marking: () => boolean
  /** Triangles of the UV islands selected in the UV editor, tinted in the viewport. */
  highlight?: Uint32Array
  onClick: (hit: SeamHit, mods: { shift: boolean; ctrl: boolean }) => void
}

export interface SeamHost {
  canvas: HTMLCanvasElement
  camera: () => THREE.Camera
  objectFor: (id: string) => THREE.Object3D | undefined
}

/**
 * UV seams in the viewport (B7.1/B7.2): draws the seams of the active mesh in red over it and,
 * with the marking tool, turns a click (not a drag, which still orbits) into the nearest edge.
 */
export class SeamController {
  private binding: SeamBinding | null = null
  private bvh: TriangleBVH | null = null
  private readonly lines: THREE.LineSegments
  private readonly tint: THREE.Mesh
  private down: { x: number; y: number } | null = null
  private clicked = false
  private readonly host: SeamHost

  constructor(host: SeamHost) {
    this.host = host
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ toneMapped: false, color: 0xff4d4d, depthTest: false, transparent: true, opacity: 0.95 }))
    this.lines.renderOrder = 999
    this.lines.userData.formaxHelper = true
    this.lines.raycast = () => {}
    this.lines.matrixAutoUpdate = false
    this.tint = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x8b8fff, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }))
    this.tint.renderOrder = 998
    this.tint.userData.formaxHelper = true
    this.tint.raycast = () => {}
    this.tint.matrixAutoUpdate = false
    host.canvas.addEventListener('pointerdown', this.onDown, { capture: true })
    host.canvas.addEventListener('pointerup', this.onUp, { capture: true })
  }

  get active(): boolean {
    return this.binding !== null
  }

  /** True once after a seam click, so it is not also taken as a selection click. */
  consumeClick(): boolean {
    const c = this.clicked
    this.clicked = false
    return c
  }

  set(binding: SeamBinding | null): void {
    const sameMesh = binding && this.binding && binding.positions === this.binding.positions && binding.indices === this.binding.indices
    this.binding = binding
    if (!sameMesh) this.bvh = binding ? new TriangleBVH(binding.positions, binding.indices) : null
    const geo = this.lines.geometry
    geo.setAttribute('position', new THREE.BufferAttribute(binding?.segments ?? new Float32Array(0), 3))
    geo.computeBoundingSphere()
    // Selected islands: their triangles over the surface.
    const tg = new THREE.BufferGeometry()
    if (binding?.highlight?.length) {
      tg.setAttribute('position', new THREE.BufferAttribute(binding.positions, 3))
      const tris = binding.highlight
      const index = new Uint32Array(tris.length * 3)
      for (let i = 0; i < tris.length; i++) index.set(binding.indices.subarray(tris[i]! * 3, tris[i]! * 3 + 3), i * 3)
      tg.setIndex(new THREE.BufferAttribute(index, 1))
    }
    this.tint.geometry.dispose()
    this.tint.geometry = tg
    this.install()
  }

  /** Colour of the island highlight (the theme accent). */
  setAccent(color: string): void {
    ;(this.tint.material as THREE.MeshBasicMaterial).color.set(color)
  }

  /** Re-attaches the overlay to the target object (again after the document recreated it). */
  install(): void {
    const b = this.binding
    const target = b ? this.host.objectFor(b.nodeId) : undefined
    if (!b || !target) {
      this.lines.removeFromParent()
      this.tint.removeFromParent()
      return
    }
    if (this.lines.parent !== target) target.add(this.lines)
    if (this.tint.parent !== target) target.add(this.tint)
    this.lines.matrix.identity()
    this.tint.matrix.identity()
    this.lines.visible = b.segments.length > 0
    this.tint.visible = !!b.highlight?.length
  }

  private hit(e: PointerEvent): SeamHit | null {
    const b = this.binding
    const target = b ? this.host.objectFor(b.nodeId) : undefined
    if (!b || !target || !this.bvh) return null
    const rect = this.host.canvas.getBoundingClientRect()
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    const rc = new THREE.Raycaster()
    rc.setFromCamera(ndc, this.host.camera())
    target.updateWorldMatrix(true, false)
    const ray = rc.ray.clone().applyMatrix4(target.matrixWorld.clone().invert())
    const h = this.bvh.raycast(ray.origin.x, ray.origin.y, ray.origin.z, ray.direction.x, ray.direction.y, ray.direction.z, 0, Infinity)
    if (!h) return null
    const idx = b.indices, p = b.positions
    const v = [idx[h.tri * 3]!, idx[h.tri * 3 + 1]!, idx[h.tri * 3 + 2]!]
    const P = (i: number) => new THREE.Vector3(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)
    const q = ray.origin.clone().addScaledVector(ray.direction, h.t)
    // Nearest edge of the triangle to the hit point, and its nearest vertex.
    let best = 0, bestD = Infinity
    for (let k = 0; k < 3; k++) {
      const d = new THREE.Line3(P(v[k]!), P(v[(k + 1) % 3]!)).closestPointToPoint(q, true, new THREE.Vector3()).distanceTo(q)
      if (d < bestD) {
        bestD = d
        best = k
      }
    }
    const a = v[best]!, c = v[(best + 1) % 3]!
    const vertex = P(a).distanceTo(q) <= P(c).distanceTo(q) ? a : c
    return { a, b: c, vertex }
  }

  private onDown = (e: PointerEvent) => {
    if (isGizmoPress(e)) {
      this.down = null
      return
    }
    this.down = e.button === 0 && !e.altKey && this.binding?.marking() ? { x: e.clientX, y: e.clientY } : null
  }

  private onUp = (e: PointerEvent) => {
    const d = this.down
    this.down = null
    const b = this.binding
    if (!d || !b || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return
    const h = this.hit(e)
    if (!h) return
    this.clicked = true
    b.onClick(h, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey })
  }

  dispose(): void {
    this.host.canvas.removeEventListener('pointerdown', this.onDown, { capture: true })
    this.host.canvas.removeEventListener('pointerup', this.onUp, { capture: true })
    this.lines.removeFromParent()
    this.lines.geometry.dispose()
    ;(this.lines.material as THREE.Material).dispose()
    this.tint.removeFromParent()
    this.tint.geometry.dispose()
    ;(this.tint.material as THREE.Material).dispose()
  }
}
