/**
 * Hashed uniform grid over the vertices with O(1) updates (doubly linked lists in typed arrays),
 * for "vertices within the brush sphere" queries. Sparse by construction, so it scales with the
 * vertex count, not with the bounding volume. Pure TS: src/geometry may not import three, so this
 * replaces three-mesh-bvh for vertex queries (the engine still raycasts with the BVH).
 */
/** One hashed grid level. */
class GridLevel {
  readonly cellSize: number
  private readonly mask: number
  private readonly head: Int32Array
  private readonly next: Int32Array
  private readonly prev: Int32Array
  private readonly bucketOf: Int32Array
  /** Buckets visited by the current query (several cells can share a bucket). */
  private readonly visited: Uint32Array
  private queryId = 0

  constructor(positions: Float32Array, cellSize: number) {
    const n = positions.length / 3
    this.cellSize = Math.max(cellSize, 1e-9)
    let size = 1024
    while (size < n) size <<= 1
    this.mask = size - 1
    this.head = new Int32Array(size).fill(-1)
    this.visited = new Uint32Array(size)
    this.next = new Int32Array(n)
    this.prev = new Int32Array(n)
    this.bucketOf = new Int32Array(n)
    for (let i = 0; i < n; i++) this.insert(i, this.bucketFor(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!))
  }

  private bucket(ix: number, iy: number, iz: number): number {
    return (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) & this.mask
  }

  private bucketFor(x: number, y: number, z: number): number {
    const c = this.cellSize
    return this.bucket(Math.floor(x / c), Math.floor(y / c), Math.floor(z / c))
  }

  private insert(v: number, bucket: number): void {
    const h = this.head[bucket]!
    this.next[v] = h
    this.prev[v] = -1
    if (h >= 0) this.prev[h] = v
    this.head[bucket] = v
    this.bucketOf[v] = bucket
  }

  private remove(v: number): void {
    const p = this.prev[v]!
    const n = this.next[v]!
    if (p >= 0) this.next[p] = n
    else this.head[this.bucketOf[v]!] = n
    if (n >= 0) this.prev[n] = p
  }

  /** Call after moving vertices. */
  update(positions: Float32Array, verts: Uint32Array): void {
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]!
      const bucket = this.bucketFor(positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!)
      if (bucket !== this.bucketOf[v]) {
        this.remove(v)
        this.insert(v, bucket)
      }
    }
  }

  /**
   * Vertices within `radius` of the centre, written to `out`/`dist`. Returns the total found,
   * which can exceed `out.length`: then the caller must grow the buffers and query again.
   */
  query(positions: Float32Array, cx: number, cy: number, cz: number, radius: number, out: Uint32Array, dist: Float32Array): number {
    const r2 = radius * radius
    const c = this.cellSize
    const x0 = Math.floor((cx - radius) / c)
    const x1 = Math.floor((cx + radius) / c)
    const y0 = Math.floor((cy - radius) / c)
    const y1 = Math.floor((cy + radius) / c)
    const z0 = Math.floor((cz - radius) / c)
    const z1 = Math.floor((cz + radius) / c)
    const id = ++this.queryId
    let count = 0
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const b = this.bucket(x, y, z)
          if (this.visited[b] === id) continue
          this.visited[b] = id
          for (let v = this.head[b]!; v >= 0; v = this.next[v]!) {
            const dx = positions[v * 3]! - cx
            const dy = positions[v * 3 + 1]! - cy
            const dz = positions[v * 3 + 2]! - cz
            const d2 = dx * dx + dy * dy + dz * dz
            if (d2 <= r2) {
              if (count < out.length) {
                out[count] = v
                dist[count] = Math.sqrt(d2)
              }
              count++
            }
          }
        }
      }
    }
    return count
  }
}

/**
 * Several grid levels (cell × 1, × 8, × 64): each query uses the finest level whose cells per axis
 * stay small, so big brushes don't pay for scanning thousands of empty cells.
 */
export class SpatialGrid {
  readonly cellSize: number
  private readonly levels: GridLevel[]

  constructor(positions: Float32Array, cellSize: number, levels = 3) {
    this.cellSize = Math.max(cellSize, 1e-9)
    this.levels = Array.from({ length: levels }, (_, i) => new GridLevel(positions, this.cellSize * 8 ** i))
  }

  /** Twice the average edge length: a dab of a few edges touches few cells. */
  static suggestedCellSize(positions: Float32Array, indices: Uint32Array): number {
    let sum = 0
    let count = 0
    const step = Math.max(3, Math.floor(indices.length / 30000 / 3) * 3)
    for (let t = 0; t + 2 < indices.length; t += step) {
      const a = indices[t]! * 3
      const b = indices[t + 1]! * 3
      sum += Math.hypot(positions[a]! - positions[b]!, positions[a + 1]! - positions[b + 1]!, positions[a + 2]! - positions[b + 2]!)
      count++
    }
    return count ? (sum / count) * 2 : 1
  }

  update(positions: Float32Array, verts: Uint32Array): void {
    for (const level of this.levels) level.update(positions, verts)
  }

  query(positions: Float32Array, cx: number, cy: number, cz: number, radius: number, out: Uint32Array, dist: Float32Array): number {
    let level = this.levels[this.levels.length - 1]!
    for (const l of this.levels) {
      if ((2 * radius) / l.cellSize <= 8) {
        level = l
        break
      }
    }
    return level.query(positions, cx, cy, cz, radius, out, dist)
  }
}
