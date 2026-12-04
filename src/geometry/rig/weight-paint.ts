/**
 * Weight painting session (B11.3), pure TS. Edits the 4-influence skin weights of one mesh in
 * place while the user paints (the document gets one command when the session commits, like
 * sculpting and texture painting). Brushes work in the mesh's rest (bind) space: add or remove
 * weight of one bone, or smooth it towards the neighbours. Every vertex keeps weights summing to
 * 1: the painted bone's change is taken from (or given back to) the other influences in
 * proportion, and vertices at the same position (UV seams) always share their weights.
 */
import { weld } from './weights'

export type WeightBrush = 'add' | 'subtract' | 'smooth'

export interface WeightDab {
  /** Rest-space centre and radius. */
  center: [number, number, number]
  radius: number
  bone: number
  /** 0–1 per dab. */
  strength: number
  mode: WeightBrush
  /** 0 = soft falloff, 1 = hard edge. */
  hardness?: number
}

const K = 4
const MAX_UNDO = 40

export class WeightSession {
  readonly joints: Uint32Array
  readonly weights: Float32Array
  readonly vertexCount: number
  private readonly positions: Float32Array
  private readonly weldMap: Uint32Array
  /** Members of each welded vertex (CSR). */
  private readonly groupStart: Uint32Array
  private readonly groupItems: Uint32Array
  /** Welded neighbours (CSR), for smoothing. */
  private readonly nbrStart: Uint32Array
  private readonly nbrItems: Uint32Array
  /** Uniform grid over the welded vertices. */
  private readonly cell: number
  private readonly origin: [number, number, number]
  private readonly dims: [number, number, number]
  private readonly cellStart: Uint32Array
  private readonly cellItems: Uint32Array
  /** Bone that receives weight a vertex loses when it has no other influence (e.g. the parent). */
  private readonly fallback: Int32Array
  private undoStack: { j: Uint32Array; w: Float32Array }[] = []
  private redoStack: { j: Uint32Array; w: Float32Array }[] = []
  private before: { j: Uint32Array; w: Float32Array } | null = null

  /**
   * `positions` and `indices` of the mesh (rest space), its `joints`/`weights` (copied) and, per
   * bone, the bone to fall back to (parent, or -1).
   */
  constructor(positions: Float32Array, indices: Uint32Array, joints: Uint32Array, weights: Float32Array, fallback: Int32Array) {
    this.positions = positions
    this.vertexCount = positions.length / 3
    this.joints = Uint32Array.from(joints)
    this.weights = Float32Array.from(weights)
    this.fallback = fallback
    const { map, count } = weld(positions)
    this.weldMap = map
    // Groups.
    const gCount = new Uint32Array(count + 1)
    for (let i = 0; i < map.length; i++) gCount[map[i]! + 1]!++
    for (let g = 0; g < count; g++) gCount[g + 1]! += gCount[g]!
    this.groupStart = gCount
    this.groupItems = new Uint32Array(map.length)
    const fill = gCount.slice(0, count)
    for (let i = 0; i < map.length; i++) this.groupItems[fill[map[i]!]!++] = i
    // Neighbours over welded edges.
    const sets: Set<number>[] = Array.from({ length: count }, () => new Set())
    for (let t = 0; t + 2 < indices.length; t += 3) {
      const a = map[indices[t]!]!, b = map[indices[t + 1]!]!, c = map[indices[t + 2]!]!
      sets[a]!.add(b).add(c)
      sets[b]!.add(a).add(c)
      sets[c]!.add(a).add(b)
    }
    this.nbrStart = new Uint32Array(count + 1)
    for (let g = 0; g < count; g++) this.nbrStart[g + 1] = this.nbrStart[g]! + sets[g]!.size - (sets[g]!.has(g) ? 1 : 0)
    this.nbrItems = new Uint32Array(this.nbrStart[count]!)
    for (let g = 0, o = 0; g < count; g++) for (const n of sets[g]!) if (n !== g) this.nbrItems[o++] = n
    // Grid.
    const min: [number, number, number] = [Infinity, Infinity, Infinity]
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < positions.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, positions[i + a]!)
        max[a] = Math.max(max[a]!, positions[i + a]!)
      }
    }
    if (!isFinite(min[0])) min.fill(0), max.fill(0)
    const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1
    this.cell = diag / 48
    this.origin = min
    this.dims = [0, 1, 2].map((a) => Math.max(1, Math.ceil((max[a]! - min[a]!) / this.cell) + 1)) as [number, number, number]
    const cells = this.dims[0] * this.dims[1] * this.dims[2]
    const cStart = new Uint32Array(cells + 1)
    const cellOf = new Uint32Array(count)
    const rep = (g: number) => this.groupItems[this.groupStart[g]!]! * 3
    for (let g = 0; g < count; g++) {
      const p = rep(g)
      const c = this.cellIndex(positions[p]!, positions[p + 1]!, positions[p + 2]!)
      cellOf[g] = c
      cStart[c + 1]!++
    }
    for (let c = 0; c < cells; c++) cStart[c + 1]! += cStart[c]!
    this.cellStart = cStart
    this.cellItems = new Uint32Array(count)
    const cf = cStart.slice(0, cells)
    for (let g = 0; g < count; g++) this.cellItems[cf[cellOf[g]!]!++] = g
  }

  private cellIndex(x: number, y: number, z: number): number {
    const c = (v: number, a: number) => Math.min(this.dims[a]! - 1, Math.max(0, Math.floor((v - this.origin[a]!) / this.cell)))
    return c(x, 0) + this.dims[0] * (c(y, 1) + this.dims[1] * c(z, 2))
  }

  /** Weight of `bone` at vertex `v` (0 when it is not one of its influences). */
  weightOf(v: number, bone: number): number {
    for (let k = 0; k < K; k++) if (this.joints[v * K + k] === bone && this.weights[v * K + k]! > 0) return this.weights[v * K + k]!
    return 0
  }

  /** Bone with the most weight at vertex `v`. */
  strongest(v: number): number {
    let best = 0
    for (let k = 1; k < K; k++) if (this.weights[v * K + k]! > this.weights[v * K + best]!) best = k
    return this.joints[v * K + best]!
  }

  /** Per-vertex RGB heat map of `bone` (blue 0 → green 0.5 → red 1) into `out` (3 per vertex). */
  colors(bone: number, out: Float32Array, vertices?: Iterable<number>): void {
    const paint = (v: number) => {
      const w = this.weightOf(v, bone)
      const r = Math.min(1, Math.max(0, 2 * w - 0.5) * 1.5)
      const g = w < 0.5 ? w * 2 : 2 - w * 2
      const b = Math.max(0, 1 - w * 2.5)
      out[v * 3] = r
      out[v * 3 + 1] = Math.max(0, g)
      out[v * 3 + 2] = b
    }
    if (vertices) for (const v of vertices) paint(v)
    else for (let v = 0; v < this.vertexCount; v++) paint(v)
  }

  /** Sets `bone`'s weight at the welded vertex `g`, rescaling the other influences (sum = 1). */
  private setWeight(g: number, bone: number, w: number): void {
    const v = this.groupItems[this.groupStart[g]!]!
    const o = v * K
    const j = this.joints, wt = this.weights
    w = Math.min(1, Math.max(0, w))
    let slot = -1
    for (let k = 0; k < K; k++) if (j[o + k] === bone) slot = k
    if (slot < 0) {
      if (w <= 0) return
      // Replace the weakest influence; its weight is shared out below.
      slot = 0
      for (let k = 1; k < K; k++) if (wt[o + k]! < wt[o + slot]!) slot = k
      j[o + slot] = bone
      wt[o + slot] = 0
    }
    let others = 0
    for (let k = 0; k < K; k++) if (k !== slot) others += wt[o + k]!
    const rest = 1 - w
    if (others > 1e-8) {
      for (let k = 0; k < K; k++) if (k !== slot) wt[o + k] = (wt[o + k]! / others) * rest
    } else if (rest > 1e-8) {
      // Nothing else holds this vertex: the remainder goes to the fallback bone (the parent);
      // a root bone with no fallback keeps the whole vertex.
      const fb = this.fallback[bone] ?? -1
      if (fb < 0 || fb === bone) w = 1
      else {
        let target = (slot + 1) % K
        for (let k = 0; k < K; k++) if (k !== slot && j[o + k] === fb) target = k
        for (let k = 0; k < K; k++) if (k !== slot) wt[o + k] = 0
        j[o + target] = fb
        wt[o + target] = rest
      }
    }
    wt[o + slot] = w
    // Copy to every vertex at this position.
    for (let i = this.groupStart[g]! + 1; i < this.groupStart[g + 1]!; i++) {
      const u = this.groupItems[i]! * K
      for (let k = 0; k < K; k++) {
        j[u + k] = j[o + k]!
        wt[u + k] = wt[o + k]!
      }
    }
  }

  beginStroke(): void {
    this.before = { j: this.joints.slice(), w: this.weights.slice() }
  }

  endStroke(): void {
    if (!this.before) return
    this.undoStack.push(this.before)
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift()
    this.redoStack = []
    this.before = null
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  undo(): boolean {
    const s = this.undoStack.pop()
    if (!s) return false
    this.redoStack.push({ j: this.joints.slice(), w: this.weights.slice() })
    this.joints.set(s.j)
    this.weights.set(s.w)
    return true
  }

  redo(): boolean {
    const s = this.redoStack.pop()
    if (!s) return false
    this.undoStack.push({ j: this.joints.slice(), w: this.weights.slice() })
    this.joints.set(s.j)
    this.weights.set(s.w)
    return true
  }

  /** Applies one dab; returns the vertices whose weights changed (all members of each group). */
  dab(d: WeightDab): number[] {
    const [cx, cy, cz] = d.center
    const r = d.radius
    if (r <= 0) return []
    const hard = Math.min(0.99, Math.max(0, d.hardness ?? 0.3))
    const lo = [cx - r, cy - r, cz - r], hi = [cx + r, cy + r, cz + r]
    const c0 = [0, 1, 2].map((a) => Math.min(this.dims[a]! - 1, Math.max(0, Math.floor((lo[a]! - this.origin[a]!) / this.cell))))
    const c1 = [0, 1, 2].map((a) => Math.min(this.dims[a]! - 1, Math.max(0, Math.floor((hi[a]! - this.origin[a]!) / this.cell))))
    const hits: [number, number][] = [] // group, falloff
    const p = this.positions
    for (let z = c0[2]!; z <= c1[2]!; z++) {
      for (let y = c0[1]!; y <= c1[1]!; y++) {
        for (let x = c0[0]!; x <= c1[0]!; x++) {
          const c = x + this.dims[0] * (y + this.dims[1] * z)
          for (let i = this.cellStart[c]!; i < this.cellStart[c + 1]!; i++) {
            const g = this.cellItems[i]!
            const v = this.groupItems[this.groupStart[g]!]! * 3
            const dist = Math.hypot(p[v]! - cx, p[v + 1]! - cy, p[v + 2]! - cz) / r
            if (dist > 1) continue
            const t = dist <= hard ? 1 : 1 - (dist - hard) / (1 - hard)
            hits.push([g, t * t * (3 - 2 * t)])
          }
        }
      }
    }
    const rep = (g: number) => this.groupItems[this.groupStart[g]!]!
    if (d.mode === 'smooth') {
      // Neighbour averages from the weights before this dab.
      const targets = hits.map(([g]) => {
        let s = 0
        const a = this.nbrStart[g]!, b = this.nbrStart[g + 1]!
        for (let i = a; i < b; i++) s += this.weightOf(rep(this.nbrItems[i]!), d.bone)
        return b > a ? s / (b - a) : this.weightOf(rep(g), d.bone)
      })
      hits.forEach(([g, f], i) => {
        const w = this.weightOf(rep(g), d.bone)
        this.setWeight(g, d.bone, w + (targets[i]! - w) * f * d.strength)
      })
    } else {
      const sign = d.mode === 'add' ? 1 : -1
      for (const [g, f] of hits) this.setWeight(g, d.bone, this.weightOf(rep(g), d.bone) + sign * f * d.strength)
    }
    const out: number[] = []
    for (const [g] of hits) for (let i = this.groupStart[g]!; i < this.groupStart[g + 1]!; i++) out.push(this.groupItems[i]!)
    return out
  }

  /** Welded vertex of a vertex (vertices with the same id share weights). */
  groupOf(v: number): number {
    return this.weldMap[v]!
  }
}
