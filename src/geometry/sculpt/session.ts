/**
 * Sculpt session (ADR 0007): the mesh being sculpted lives here, outside React and the document.
 * Mirrored dabs are computed from the same state and applied together, so symmetry is exact.
 */
import type { Brush, BrushParams, Dab } from './brush'
import { falloff } from './brush'
import { sampleAlpha, tangentFrame } from './alpha'
import { buildSculptMesh, toSourceColors, toSourceNormals, toSourcePositions, updateNormals, type SculptMesh } from './sculpt-mesh'
import { verticesOfGroup, type Polygroups } from './polygroups'
import { SpatialGrid } from './spatial-grid'
import { SculptUndo } from './undo'

export interface Symmetry {
  x: boolean
  y: boolean
  z: boolean
}

export interface DabResult {
  /** Vertices whose position changed (for partial GPU uploads). */
  verts: Uint32Array
  /** Vertices whose normal was recomputed (moved vertices and their neighbours). */
  normals: number[]
  /** The mask changed (the viewport recolours `verts`). */
  mask?: boolean
  /** Vertex colours changed (the viewport recolours `verts`). */
  color?: boolean
}

interface GrabState {
  entries: { verts: Uint32Array; weights: Float32Array; sign: [number, number, number] }[]
  /** Positions when the grab started, per touched vertex. */
  touched: Uint32Array
  origin: Float32Array
}

export class SculptSession {
  readonly mesh: SculptMesh
  readonly grid: SpatialGrid
  readonly undoStack: SculptUndo
  symmetry: Symmetry = { x: false, y: false, z: false }
  /** Polygon groups (B9.4), made on demand; null until generated. */
  polygroups: Polygroups | null = null
  /** Limit each stroke to the polygroup under where it starts. */
  groupLock = false
  /** Group of the triangle where the last stroke started (-1 = none). */
  lastGroup = -1
  /** Tint the viewport by group. */
  showPolygroups = false
  /** Group shown at each vertex (one of its triangles'), -1 = none; follows `polygroups`. */
  vertexGroups: Int32Array | null = null
  /** Vertices touched by the current/last stroke (adaptive refinement, B9.7). */
  readonly strokeRegion: Uint8Array
  /** Brush radius (mesh units) of the last dab. */
  lastRadius = 0
  /** Group the current stroke paints (-1 until the stroke's first polygroup dab). */
  private paintingGroup = -1
  /** The last stroke painted polygroups (sculpt mode commits it to the document). */
  groupsPainted = false
  /** Vertices the current stroke may move (group lock), or null. */
  private allowed: Uint8Array | null = null

  private queryVerts: Uint32Array
  private queryDist: Float32Array
  private weights: Float32Array
  private out: Float32Array
  private readonly stamp: Uint32Array
  private stampId = 0
  private readonly accum: Float32Array
  private grab: GrabState | null = null

  constructor(positions: Float32Array, indices: Uint32Array, options: { undoBudgetBytes?: number; colors?: Float32Array } = {}) {
    this.mesh = buildSculptMesh(positions, indices, options.colors)
    this.grid = new SpatialGrid(this.mesh.positions, SpatialGrid.suggestedCellSize(this.mesh.positions, this.mesh.indices))
    this.undoStack = new SculptUndo(this.mesh.vertexCount, options.undoBudgetBytes)
    const cap = 4096
    this.queryVerts = new Uint32Array(cap)
    this.queryDist = new Float32Array(cap)
    this.weights = new Float32Array(cap)
    this.out = new Float32Array(cap * 3)
    this.stamp = new Uint32Array(this.mesh.vertexCount)
    this.accum = new Float32Array(this.mesh.vertexCount * 3)
    this.strokeRegion = new Uint8Array(this.mesh.vertexCount)
  }

  /** `tri`: triangle under the pointer when the stroke starts (polygroup lock). */
  beginStroke(tri = -1): void {
    this.undoStack.beginStroke()
    this.strokeRegion.fill(0)
    this.paintingGroup = -1
    this.groupsPainted = false
    const groups = this.polygroups
    this.lastGroup = groups && tri >= 0 && tri < groups.ids.length ? groups.ids[tri]! : -1
    this.allowed = this.groupLock && this.lastGroup >= 0 ? verticesOfGroup(this.mesh, groups!, this.lastGroup, this.allowed ?? undefined) : null
  }

  endStroke(): void {
    this.allowed = null
    this.grab = null
    this.undoStack.endStroke()
  }

  /** The dab plus its mirrors for the active symmetry axes, with the sign applied to each axis. */
  private mirrored(dab: Dab): { dab: Dab; sign: [number, number, number] }[] {
    let dabs: { dab: Dab; sign: [number, number, number] }[] = [{ dab, sign: [1, 1, 1] }]
    for (const axis of [0, 1, 2] as const) {
      if (!this.symmetry[(['x', 'y', 'z'] as const)[axis]]) continue
      dabs = dabs.flatMap((entry) => {
        const center = [...entry.dab.center] as [number, number, number]
        const normal = [...entry.dab.normal] as [number, number, number]
        const sign = [...entry.sign] as [number, number, number]
        center[axis] = -center[axis]!
        normal[axis] = -normal[axis]!
        sign[axis] = -sign[axis]!
        return [entry, { dab: { ...entry.dab, center, normal }, sign }]
      })
    }
    return dabs
  }

  private ensureCapacity(n: number): void {
    if (n <= this.queryVerts.length) return
    const cap = Math.max(n, this.queryVerts.length * 2)
    this.queryVerts = new Uint32Array(cap)
    this.queryDist = new Float32Array(cap)
    this.weights = new Float32Array(cap)
    this.out = new Float32Array(cap * 3)
  }

  /** Applies one dab (and its mirrors). */
  applyDab(brush: Brush, dab: Dab, params: BrushParams): DabResult {
    const m = this.mesh
    const id = ++this.stampId
    const touched: number[] = []
    // One alpha frame for the stroke's dab; mirrored dabs use its mirror image (exact symmetry).
    const base = params.alpha ? tangentFrame(dab.normal) : null
    for (const { dab: d, sign } of this.mirrored(dab)) {
      let count = this.grid.query(m.positions, d.center[0], d.center[1], d.center[2], params.radius, this.queryVerts, this.queryDist)
      if (count > this.queryVerts.length) {
        // The buffers were too small: the query reports the real total, so one retry is enough.
        this.ensureCapacity(count)
        count = this.grid.query(m.positions, d.center[0], d.center[1], d.center[2], params.radius, this.queryVerts, this.queryDist)
      }
      const scale = params.strength * d.pressure
      // Mirrored dabs see the scene from the mirrored side too.
      const view = params.viewDir ? [params.viewDir[0] * sign[0], params.viewDir[1] * sign[1], params.viewDir[2] * sign[2]] : null
      // The alpha lies on the dab's tangent plane (mirrored dabs mirror it with their normal).
      const frame = base
        ? ([0, 1].map((k) => [base[k]![0] * sign[0], base[k]![1] * sign[1], base[k]![2] * sign[2]]) as [[number, number, number], [number, number, number]])
        : null
      for (let i = 0; i < count; i++) {
        const v = this.queryVerts[i]!
        const mask = (params.useMask && brush.target !== 'mask' ? 1 - m.mask[v]! : 1) * (this.allowed ? this.allowed[v]! : 1)
        const facing = view ? m.normals[v * 3]! * view[0]! + m.normals[v * 3 + 1]! * view[1]! + m.normals[v * 3 + 2]! * view[2]! : -1
        let w = facing < 0 ? falloff(this.queryDist[i]! / params.radius, params.hardness) * scale * mask : 0
        if (frame && w > 0) {
          const ox = m.positions[v * 3]! - d.center[0], oy = m.positions[v * 3 + 1]! - d.center[1], oz = m.positions[v * 3 + 2]! - d.center[2]
          const [t, b] = frame
          w *= sampleAlpha(params.alpha!, (ox * t[0] + oy * t[1] + oz * t[2]) / params.radius, (ox * b[0] + oy * b[1] + oz * b[2]) / params.radius)
        }
        this.weights[i] = w
      }
      this.out.fill(0, 0, count * 3)
      brush.displace({ mesh: m, dab: d, params, verts: this.queryVerts, weights: this.weights, count, out: this.out })
      for (let i = 0; i < count; i++) {
        const v = this.queryVerts[i]!
        if (this.stamp[v] !== id) {
          this.stamp[v] = id
          this.accum[v * 3] = 0
          this.accum[v * 3 + 1] = 0
          this.accum[v * 3 + 2] = 0
          touched.push(v)
        }
        this.accum[v * 3] = this.accum[v * 3]! + this.out[i * 3]!
        this.accum[v * 3 + 1] = this.accum[v * 3 + 1]! + this.out[i * 3 + 1]!
        this.accum[v * 3 + 2] = this.accum[v * 3 + 2]! + this.out[i * 3 + 2]!
      }
    }
    const verts = Uint32Array.from(touched)
    this.undoStack.touch(m.positions, m.mask, verts, verts.length, m.colors)
    this.lastRadius = params.radius
    if (brush.target !== 'mask' && brush.target !== 'color' && brush.target !== 'group') for (let i = 0; i < verts.length; i++) this.strokeRegion[verts[i]!] = 1
    if (brush.target === 'group') return this.paintGroups(verts, params.invert)
    if (brush.target === 'mask') {
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]!
        m.mask[v] = Math.min(1, Math.max(0, m.mask[v]! + this.accum[v * 3]!))
      }
      return { verts, normals: [], mask: true }
    }
    if (brush.target === 'color') {
      // Ctrl (invert) paints white back.
      const c = params.invert || !params.color ? [1, 1, 1] : params.color
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]! * 3
        const k = Math.min(1, this.accum[v]!)
        for (let a = 0; a < 3; a++) m.colors[v + a] = m.colors[v + a]! + (c[a]! - m.colors[v + a]!) * k
      }
      m.hasColors = true
      return { verts, normals: [], color: true }
    }
    const p = m.positions
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]! * 3
      p[v] = p[v]! + this.accum[v]!
      p[v + 1] = p[v + 1]! + this.accum[v + 1]!
      p[v + 2] = p[v + 2]! + this.accum[v + 2]!
    }
    this.grid.update(p, verts)
    const normals: number[] = []
    updateNormals(m, verts, this.stamp, ++this.stampId, normals)
    return { verts, normals }
  }

  /** Grab: freezes the vertices under the dab (and its mirrors) and their weights. */
  beginGrab(dab: Dab, params: BrushParams): void {
    const m = this.mesh
    const entries: GrabState['entries'] = []
    const id = ++this.stampId
    const touched: number[] = []
    for (const { dab: d, sign } of this.mirrored(dab)) {
      let count = this.grid.query(m.positions, d.center[0], d.center[1], d.center[2], params.radius, this.queryVerts, this.queryDist)
      if (count > this.queryVerts.length) {
        this.ensureCapacity(count)
        count = this.grid.query(m.positions, d.center[0], d.center[1], d.center[2], params.radius, this.queryVerts, this.queryDist)
      }
      const verts = this.queryVerts.slice(0, count)
      const weights = new Float32Array(count)
      for (let i = 0; i < count; i++) {
        const v = verts[i]!
        weights[i] = falloff(this.queryDist[i]! / params.radius, params.hardness) * d.pressure * (params.useMask ? 1 - m.mask[v]! : 1) * (this.allowed ? this.allowed[v]! : 1)
        if (this.stamp[v] !== id) {
          this.stamp[v] = id
          touched.push(v)
        }
      }
      entries.push({ verts, weights, sign })
    }
    const t = Uint32Array.from(touched)
    const origin = new Float32Array(t.length * 3)
    for (let i = 0; i < t.length; i++) origin.set(m.positions.subarray(t[i]! * 3, t[i]! * 3 + 3), i * 3)
    this.undoStack.touch(m.positions, m.mask, t, t.length, m.colors)
    this.lastRadius = params.radius
    for (let i = 0; i < t.length; i++) this.strokeRegion[t[i]!] = 1
    this.grab = { entries, touched: t, origin }
  }

  /** Grab: moves the frozen vertices by `delta` (mesh space) from where they started. */
  updateGrab(delta: [number, number, number]): DabResult {
    const g = this.grab
    if (!g) return { verts: new Uint32Array(0), normals: [] }
    const m = this.mesh
    const p = m.positions
    for (let i = 0; i < g.touched.length; i++) {
      const v = g.touched[i]! * 3
      p[v] = g.origin[i * 3]!
      p[v + 1] = g.origin[i * 3 + 1]!
      p[v + 2] = g.origin[i * 3 + 2]!
    }
    for (const { verts, weights, sign } of g.entries) {
      const dx = delta[0] * sign[0]
      const dy = delta[1] * sign[1]
      const dz = delta[2] * sign[2]
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]! * 3
        const w = weights[i]!
        p[v] = p[v]! + dx * w
        p[v + 1] = p[v + 1]! + dy * w
        p[v + 2] = p[v + 2]! + dz * w
      }
    }
    this.grid.update(p, g.touched)
    const normals: number[] = []
    updateNormals(m, g.touched, this.stamp, ++this.stampId, normals)
    return { verts: g.touched, normals }
  }

  /** Mask operations over the whole mesh (one undo step each). */
  editMask(op: 'clear' | 'invert' | 'fill'): Uint32Array {
    const m = this.mesh
    const all = new Uint32Array(m.vertexCount)
    for (let i = 0; i < all.length; i++) all[i] = i
    this.undoStack.beginStroke()
    this.undoStack.touch(m.positions, m.mask, all, all.length, m.colors)
    for (let v = 0; v < m.vertexCount; v++) m.mask[v] = op === 'clear' ? 0 : op === 'fill' ? 1 : 1 - m.mask[v]!
    this.undoStack.endStroke()
    return all
  }

  /** Sets (or clears) the polygroups. Returns every vertex, to recolour. */
  setPolygroups(groups: Polygroups | null): Uint32Array {
    const m = this.mesh
    this.polygroups = groups
    this.lastGroup = -1
    this.vertexGroups = null
    if (groups) {
      const vg = new Int32Array(m.vertexCount).fill(-1)
      for (let f = 0; f < groups.ids.length; f++) for (let k = 0; k < 3; k++) vg[m.indices[f * 3 + k]!] = groups.ids[f]!
      this.vertexGroups = vg
    }
    const all = new Uint32Array(m.vertexCount)
    for (let i = 0; i < all.length; i++) all[i] = i
    return all
  }

  /** Group painting: triangles whose three vertices were marked by this dab join the stroke's group. */
  private paintGroups(verts: Uint32Array, invert: boolean): DabResult {
    const m = this.mesh
    let all: Uint32Array | null = null
    if (!this.polygroups) all = this.setPolygroups({ ids: new Uint32Array(m.triangleCount), count: 1 })
    // Painting groups only makes sense while they are shown.
    if (!this.showPolygroups) {
      this.showPolygroups = true
      all ??= Uint32Array.from({ length: m.vertexCount }, (_, i) => i)
    }
    const g = this.polygroups!
    if (this.paintingGroup < 0) this.paintingGroup = invert ? 0 : g.count++
    const group = this.paintingGroup
    const marked = new Set<number>()
    for (let i = 0; i < verts.length; i++) if (this.accum[verts[i]! * 3]! > 0.5) marked.add(verts[i]!)
    const recolor: number[] = []
    for (const v of marked) {
      for (let k = m.vtOffsets[v]!; k < m.vtOffsets[v + 1]!; k++) {
        const t = m.vtList[k]!
        if (g.ids[t] === group) continue
        if (!marked.has(m.indices[t * 3]!) || !marked.has(m.indices[t * 3 + 1]!) || !marked.has(m.indices[t * 3 + 2]!)) continue
        g.ids[t] = group
        this.groupsPainted = true
        for (let c = 0; c < 3; c++) {
          const u = m.indices[t * 3 + c]!
          if (this.vertexGroups) this.vertexGroups[u] = group
          recolor.push(u)
        }
      }
    }
    return { verts: all ?? Uint32Array.from(recolor), normals: [], color: true }
  }

  /** Polygroups per source triangle (to save with the mesh), or null. */
  toSourcePolygroups(sourceTriangles: number): Uint32Array | null {
    const g = this.polygroups
    if (!g) return null
    const out = new Uint32Array(sourceTriangles)
    for (let w = 0; w < g.ids.length; w++) out[this.mesh.triSource[w]!] = g.ids[w]!
    return out
  }

  /** Polygroups saved with the mesh (one per source triangle); ignored if the count differs. */
  loadSourcePolygroups(source: Uint32Array, sourceTriangles: number): boolean {
    if (source.length !== sourceTriangles) return false
    const ids = new Uint32Array(this.mesh.triangleCount)
    let count = 0
    for (let w = 0; w < ids.length; w++) {
      ids[w] = source[this.mesh.triSource[w]!]!
      count = Math.max(count, ids[w]! + 1)
    }
    this.setPolygroups({ ids, count })
    return true
  }

  /** Masks every vertex outside `group` (one undo step). Vertices on its border stay free. */
  maskOutsideGroup(group: number): Uint32Array | null {
    const groups = this.polygroups
    if (!groups || group < 0 || group >= groups.count) return null
    const m = this.mesh
    const inside = verticesOfGroup(m, groups, group)
    const all = new Uint32Array(m.vertexCount)
    for (let i = 0; i < all.length; i++) all[i] = i
    this.undoStack.beginStroke()
    this.undoStack.touch(m.positions, m.mask, all, all.length, m.colors)
    for (let v = 0; v < m.vertexCount; v++) m.mask[v] = inside[v] ? 0 : 1
    this.undoStack.endStroke()
    return all
  }

  undo(): Uint32Array | null {
    return this.refreshAfter(this.undoStack.undo(this.mesh.positions, this.mesh.mask, this.mesh.colors))
  }

  redo(): Uint32Array | null {
    return this.refreshAfter(this.undoStack.redo(this.mesh.positions, this.mesh.mask, this.mesh.colors))
  }

  private refreshAfter(verts: Uint32Array | null): Uint32Array | null {
    if (!verts) return null
    this.grid.update(this.mesh.positions, verts)
    updateNormals(this.mesh, verts, this.stamp, ++this.stampId)
    return verts
  }

  /** Result in the original vertex layout, for the single document command (consolidation). */
  toSourcePositions(): Float32Array {
    return toSourcePositions(this.mesh)
  }

  toSourceNormals(): Float32Array {
    return toSourceNormals(this.mesh)
  }

  /** Vertex colours in the original layout, or null when the mesh has none (never painted). */
  toSourceColors(): Float32Array | null {
    return this.mesh.hasColors ? toSourceColors(this.mesh) : null
  }
}

