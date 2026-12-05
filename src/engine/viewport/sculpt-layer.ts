/**
 * Viewport side of sculpt mode (ADR 0007): draws the SculptSession's buffers directly (no copy,
 * no SceneSync rebuild), uploads only the dirty ranges, raycasts with a BVH and shows the brush
 * cursor. The session itself (src/geometry/sculpt) knows nothing about Three.
 */
import * as THREE from 'three'
import { polygroupColor } from '@/geometry/sculpt/polygroups'
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh'
import type { SculptSession } from '@/geometry/sculpt/session'

/** Max separate upload ranges per frame; closer ranges are merged beyond this. */
const MAX_RANGES = 48

/** Procedural clay MatCap (no asset needed). */
function createMatcap(): THREE.Texture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const grad = g.createRadialGradient(size * 0.38, size * 0.32, size * 0.04, size * 0.5, size * 0.5, size * 0.52)
  grad.addColorStop(0, '#f4ece4')
  grad.addColorStop(0.35, '#c9b8aa')
  grad.addColorStop(0.75, '#7d6c62')
  grad.addColorStop(1, '#2e2723')
  g.fillStyle = '#2e2723'
  g.fillRect(0, 0, size, size)
  g.fillStyle = grad
  g.beginPath()
  g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  g.fill()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export interface SculptHit {
  /** Mesh-space point and normal. */
  point: THREE.Vector3
  normal: THREE.Vector3
  /** World-space point (for the cursor and the pixel → world radius). */
  worldPoint: THREE.Vector3
  /** Triangle hit (sculpt mesh index). */
  tri: number
}

export class SculptLayer {
  readonly mesh: THREE.Mesh
  private readonly geometry = new THREE.BufferGeometry()
  /** Mask shown as darker vertex colour (1 = free, 0.4 = fully masked). */
  private readonly colors: Float32Array
  private readonly cursor: THREE.Mesh
  private readonly matcap = createMatcap()
  private readonly bvh: MeshBVH
  private readonly raycaster = new THREE.Raycaster()
  private dirty: number[] = []
  private dirtyStamp: Uint32Array
  private stampId = 1
  /** Bytes uploaded in the last flush (for the stats overlay). */
  lastUploadBytes = 0

  constructor(
    private readonly parent: THREE.Object3D,
    readonly session: SculptSession,
  ) {
    const m = session.mesh
    const position = new THREE.BufferAttribute(m.positions, 3)
    const normal = new THREE.BufferAttribute(m.normals, 3)
    position.setUsage(THREE.DynamicDrawUsage)
    normal.setUsage(THREE.DynamicDrawUsage)
    this.colors = new Float32Array(m.vertexCount * 3)
    for (let v = 0; v < m.vertexCount; v++) this.recolor(v)
    const color = new THREE.BufferAttribute(this.colors, 3)
    color.setUsage(THREE.DynamicDrawUsage)
    this.geometry.setAttribute('position', position)
    this.geometry.setAttribute('normal', normal)
    this.geometry.setAttribute('color', color)
    this.geometry.setIndex(new THREE.BufferAttribute(m.indices, 1))
    this.geometry.computeBoundingSphere()
    // indirect: the BVH keeps its own triangle order. Without it, MeshBVH reorders the index buffer in
    // place, which is the session's `indices`, and its vertex → triangle lists stop matching.
    this.bvh = new MeshBVH(this.geometry, { indirect: true })
    this.geometry.boundsTree = this.bvh
    this.mesh = new THREE.Mesh(this.geometry, new THREE.MeshMatcapMaterial({ toneMapped: false, matcap: this.matcap, vertexColors: true }))
    this.mesh.raycast = acceleratedRaycast
    this.mesh.userData.formaxHelper = true
    this.raycaster.firstHitOnly = true

    const ring = new THREE.RingGeometry(0.94, 1, 48)
    this.cursor = new THREE.Mesh(
      ring,
      new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xc8cbff, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }),
    )
    this.cursor.renderOrder = 10
    this.cursor.visible = false
    this.cursor.userData.formaxHelper = true
    this.dirtyStamp = new Uint32Array(m.vertexCount)
    parent.add(this.mesh, this.cursor)
  }

  /** Places the sculpt mesh where the document object is (it inherits its world matrix). */
  follow(target: THREE.Object3D): void {
    target.updateWorldMatrix(true, false)
    this.mesh.matrixAutoUpdate = false
    this.mesh.matrix.copy(target.matrixWorld)
    this.mesh.matrixWorldNeedsUpdate = true
  }

  /** Painted colour (or its polygroup's), darkened where masked. */
  private recolor(v: number): void {
    const { mesh: m, showPolygroups, vertexGroups } = this.session
    const c = 1 - 0.6 * m.mask[v]!
    const g = showPolygroups && vertexGroups ? vertexGroups[v]! : -1
    if (g >= 0) {
      const col = this.groupColor(g)
      this.colors[v * 3] = col[0] * c
      this.colors[v * 3 + 1] = col[1] * c
      this.colors[v * 3 + 2] = col[2] * c
      return
    }
    this.colors[v * 3] = m.colors[v * 3]! * c
    this.colors[v * 3 + 1] = m.colors[v * 3 + 1]! * c
    this.colors[v * 3 + 2] = m.colors[v * 3 + 2]! * c
  }

  private readonly groupColors = new Map<number, [number, number, number]>()
  private groupColor(g: number): [number, number, number] {
    let c = this.groupColors.get(g)
    if (!c) this.groupColors.set(g, (c = polygroupColor(g)))
    return c
  }

  /** Mesh-space raycast from normalized device coordinates. */
  raycast(ndc: THREE.Vector2, camera: THREE.Camera): SculptHit | null {
    this.raycaster.setFromCamera(ndc, camera)
    const hit = this.raycaster.intersectObject(this.mesh, false)[0]
    if (!hit || !hit.face) return null
    const inv = this.mesh.matrixWorld.clone().invert()
    return { point: hit.point.clone().applyMatrix4(inv), normal: hit.face.normal.clone().normalize(), worldPoint: hit.point.clone(), tri: hit.faceIndex ?? -1 }
  }

  /** Vertices changed by a dab: queued for the next upload. */
  markDirty(verts: ArrayLike<number>): void {
    const id = this.stampId
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]!
      if (this.dirtyStamp[v] !== id) {
        this.dirtyStamp[v] = id
        this.dirty.push(v)
      }
    }
  }

  /** Everything changed (undo/redo of a big stroke, rebuild). */
  markAllDirty(): void {
    this.dirty.length = 0
    for (let v = 0; v < this.session.mesh.vertexCount; v++) this.recolor(v)
    this.uploadRanges([[0, this.session.mesh.vertexCount]])
  }

  /** Uploads the dirty vertices as a few merged ranges. Call once per frame, before rendering. */
  flush(): void {
    if (!this.dirty.length) {
      this.lastUploadBytes = 0
      return
    }
    for (let i = 0; i < this.dirty.length; i++) this.recolor(this.dirty[i]!)
    const sorted = Uint32Array.from(this.dirty).sort()
    this.dirty.length = 0
    this.stampId++
    if (this.stampId === 0xffffffff) {
      this.dirtyStamp.fill(0)
      this.stampId = 1
    }
    // Runs of consecutive vertices, then merge the smallest gaps until few enough ranges remain.
    const ranges: [number, number][] = []
    let start = sorted[0]!
    let end = start + 1
    for (let i = 1; i < sorted.length; i++) {
      const v = sorted[i]!
      if (v - end <= 32) end = v + 1
      else {
        ranges.push([start, end])
        start = v
        end = v + 1
      }
    }
    ranges.push([start, end])
    while (ranges.length > MAX_RANGES) {
      let best = 0
      let gap = Infinity
      for (let i = 0; i + 1 < ranges.length; i++) {
        const g = ranges[i + 1]![0] - ranges[i]![1]
        if (g < gap) {
          gap = g
          best = i
        }
      }
      ranges[best]![1] = ranges[best + 1]![1]
      ranges.splice(best + 1, 1)
    }
    this.uploadRanges(ranges)
  }

  private uploadRanges(ranges: [number, number][]): void {
    let bytes = 0
    for (const name of ['position', 'normal', 'color'] as const) {
      const attr = this.geometry.getAttribute(name) as THREE.BufferAttribute
      attr.clearUpdateRanges()
      for (const [a, b] of ranges) {
        attr.addUpdateRange(a * 3, (b - a) * 3)
        bytes += (b - a) * 12
      }
      attr.needsUpdate = true
    }
    this.lastUploadBytes = bytes
  }

  /** After a stroke: refit the BVH and bounds so raycasts follow the new surface. */
  endStroke(): void {
    this.bvh.refit()
    this.geometry.computeBoundingSphere()
  }

  /** Brush ring at the hit, `radius` in world units; null hides it. */
  setCursor(hit: SculptHit | null, worldRadius: number, worldNormal?: THREE.Vector3): void {
    if (!hit || !worldNormal) {
      this.cursor.visible = false
      return
    }
    this.cursor.visible = true
    this.cursor.position.copy(hit.worldPoint).addScaledVector(worldNormal, worldRadius * 0.01)
    this.cursor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), worldNormal)
    this.cursor.scale.setScalar(worldRadius)
  }

  dispose(): void {
    this.mesh.removeFromParent()
    this.cursor.removeFromParent()
    this.geometry.boundsTree = undefined
    this.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.cursor.geometry.dispose()
    ;(this.cursor.material as THREE.Material).dispose()
    this.matcap.dispose()
    void this.parent
  }
}
