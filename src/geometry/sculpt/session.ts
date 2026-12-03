/**
 * Sculpt session (ADR 0007): the mesh being sculpted lives here, outside React and the document.
 * Mirrored dabs are computed from the same state and applied together, so symmetry is exact.
 */
import type { Brush, BrushParams, Dab } from './brush'
import { falloff } from './brush'
import { buildSculptMesh, toSourceNormals, toSourcePositions, updateNormals, type SculptMesh } from './sculpt-mesh'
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
}

export class SculptSession {
  readonly mesh: SculptMesh
  readonly grid: SpatialGrid
  readonly undoStack: SculptUndo
  symmetry: Symmetry = { x: false, y: false, z: false }

  private queryVerts: Uint32Array
  private queryDist: Float32Array
  private weights: Float32Array
  private out: Float32Array
  private readonly stamp: Uint32Array
  private stampId = 0
  private readonly accum: Float32Array

  constructor(positions: Float32Array, indices: Uint32Array, options: { undoBudgetBytes?: number } = {}) {
    this.mesh = buildSculptMesh(positions, indices)
    this.grid = new SpatialGrid(this.mesh.positions, SpatialGrid.suggestedCellSize(this.mesh.positions, this.mesh.indices))
    this.undoStack = new SculptUndo(this.mesh.vertexCount, options.undoBudgetBytes)
    const cap = 4096
    this.queryVerts = new Uint32Array(cap)
    this.queryDist = new Float32Array(cap)
    this.weights = new Float32Array(cap)
    this.out = new Float32Array(cap * 3)
    this.stamp = new Uint32Array(this.mesh.vertexCount)
    this.accum = new Float32Array(this.mesh.vertexCount * 3)
  }

  beginStroke(): void {
    this.undoStack.beginStroke()
  }

  endStroke(): void {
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
      for (let i = 0; i < count; i++) {
        const v = this.queryVerts[i]!
        const mask = params.useMask ? 1 - m.mask[v]! : 1
        const facing = view ? m.normals[v * 3]! * view[0]! + m.normals[v * 3 + 1]! * view[1]! + m.normals[v * 3 + 2]! * view[2]! : -1
        this.weights[i] = facing < 0 ? falloff(this.queryDist[i]! / params.radius, params.hardness) * scale * mask : 0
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
    this.undoStack.touch(m.positions, verts)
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

  undo(): Uint32Array | null {
    return this.refreshAfter(this.undoStack.undo(this.mesh.positions))
  }

  redo(): Uint32Array | null {
    return this.refreshAfter(this.undoStack.redo(this.mesh.positions))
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
}

