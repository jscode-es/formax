/**
 * Sculpt session (ADR 0007): the mesh being sculpted lives here, outside React and the document.
 * Mirrored dabs are computed from the same state and applied together, so symmetry is exact.
 */
import type { Brush, BrushParams, Dab } from './brush'
import { falloff } from './brush'
import { buildSculptMesh, toSourcePositions, updateNormals, type SculptMesh } from './sculpt-mesh'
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

  /** The dab plus its mirrors for the active symmetry axes. */
  private mirrored(dab: Dab): Dab[] {
    let dabs = [dab]
    const axes = (['x', 'y', 'z'] as const).map((a, i) => (this.symmetry[a] ? i : -1)).filter((i) => i >= 0)
    for (const axis of axes) {
      dabs = dabs.flatMap((d) => {
        const center = [...d.center] as [number, number, number]
        const normal = [...d.normal] as [number, number, number]
        center[axis] = -center[axis]!
        normal[axis] = -normal[axis]!
        return [d, { ...d, center, normal }]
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
    for (const d of this.mirrored(dab)) {
      let count = this.grid.query(m.positions, d.center[0], d.center[1], d.center[2], params.radius, this.queryVerts, this.queryDist)
      if (count > this.queryVerts.length) {
        // The buffers were too small: the query reports the real total, so one retry is enough.
        this.ensureCapacity(count)
        count = this.grid.query(m.positions, d.center[0], d.center[1], d.center[2], params.radius, this.queryVerts, this.queryDist)
      }
      const scale = params.strength * d.pressure
      for (let i = 0; i < count; i++) {
        const mask = params.useMask ? 1 - m.mask[this.queryVerts[i]!]! : 1
        this.weights[i] = falloff(this.queryDist[i]! / params.radius, params.hardness) * scale * mask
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
    updateNormals(m, verts, this.stamp, ++this.stampId)
    return { verts }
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
}
