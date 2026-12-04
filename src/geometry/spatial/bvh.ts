/**
 * Triangle BVH for ray queries in pure TS (src/geometry may not import three). Flat arrays,
 * median split on the widest axis, iterative traversal. Used by baking and future ray tools.
 */
export interface RayHit {
  t: number
  tri: number
  /** Barycentric coordinates of the hit (weights of vertices 1 and 2). */
  u: number
  v: number
}

const LEAF = 4

export class TriangleBVH {
  readonly positions: Float32Array
  readonly indices: Uint32Array
  /** Triangle order after the build (leaves reference ranges of it). */
  private readonly order: Uint32Array
  /** Per node: minX, minY, minZ, maxX, maxY, maxZ. */
  private bounds: Float32Array
  /** Per node: [first child or first triangle, count]; count 0 = inner node (children at i, i + 1). */
  private nodes: Uint32Array
  private nodeCount = 0

  constructor(positions: Float32Array, indices: Uint32Array) {
    this.positions = positions
    this.indices = indices
    const tris = indices.length / 3
    this.order = new Uint32Array(tris)
    for (let i = 0; i < tris; i++) this.order[i] = i
    const maxNodes = Math.max(1, 2 * Math.ceil(tris / LEAF) * 2)
    this.bounds = new Float32Array(maxNodes * 6)
    this.nodes = new Uint32Array(maxNodes * 2)
    // Centroids for splitting.
    const cent = new Float32Array(tris * 3)
    for (let t = 0; t < tris; t++) {
      for (let a = 0; a < 3; a++) {
        cent[t * 3 + a] = (positions[indices[t * 3]! * 3 + a]! + positions[indices[t * 3 + 1]! * 3 + a]! + positions[indices[t * 3 + 2]! * 3 + a]!) / 3
      }
    }
    if (tris) this.build(cent)
  }

  private allocNode(): number {
    const i = this.nodeCount++
    if (i >= this.nodes.length / 2) {
      const n = new Uint32Array(this.nodes.length * 2)
      n.set(this.nodes)
      this.nodes = n
      const b = new Float32Array(this.bounds.length * 2)
      b.set(this.bounds)
      this.bounds = b
    }
    return i
  }

  private build(cent: Float32Array): void {
    const root = this.allocNode()
    const stack: [number, number, number][] = [[root, 0, this.order.length]]
    const p = this.positions
    const idx = this.indices
    while (stack.length) {
      const [node, start, end] = stack.pop()!
      // Bounds of the triangles in the range.
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
      let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity
      for (let i = start; i < end; i++) {
        const t = this.order[i]!
        for (let k = 0; k < 3; k++) {
          const v = idx[t * 3 + k]! * 3
          const x = p[v]!, y = p[v + 1]!, z = p[v + 2]!
          if (x < x0) x0 = x
          if (y < y0) y0 = y
          if (z < z0) z0 = z
          if (x > x1) x1 = x
          if (y > y1) y1 = y
          if (z > z1) z1 = z
        }
        const cx = cent[t * 3]!, cy = cent[t * 3 + 1]!, cz = cent[t * 3 + 2]!
        if (cx < cx0) cx0 = cx
        if (cy < cy0) cy0 = cy
        if (cz < cz0) cz0 = cz
        if (cx > cx1) cx1 = cx
        if (cy > cy1) cy1 = cy
        if (cz > cz1) cz1 = cz
      }
      this.bounds.set([x0, y0, z0, x1, y1, z1], node * 6)
      const count = end - start
      const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0
      if (count <= LEAF || Math.max(ex, ey, ez) < 1e-12) {
        this.nodes[node * 2] = start
        this.nodes[node * 2 + 1] = count
        continue
      }
      // Partition around the midpoint of the widest centroid axis (fallback: median by count).
      const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2
      const mid = axis === 0 ? (cx0 + cx1) / 2 : axis === 1 ? (cy0 + cy1) / 2 : (cz0 + cz1) / 2
      let i = start
      let j = end - 1
      while (i <= j) {
        if (cent[this.order[i]! * 3 + axis]! < mid) i++
        else {
          const tmp = this.order[i]!
          this.order[i] = this.order[j]!
          this.order[j] = tmp
          j--
        }
      }
      let split = i
      if (split === start || split === end) split = (start + end) >> 1
      const left = this.allocNode()
      this.allocNode() // right = left + 1
      this.nodes[node * 2] = left
      this.nodes[node * 2 + 1] = 0
      stack.push([left, start, split], [left + 1, split, end])
    }
  }

  private intersectTri(t: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): [number, number, number] | null {
    const p = this.positions
    const a = this.indices[t * 3]! * 3
    const b = this.indices[t * 3 + 1]! * 3
    const c = this.indices[t * 3 + 2]! * 3
    const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!
    const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!
    const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x
    const det = e1x * hx + e1y * hy + e1z * hz
    if (det > -1e-14 && det < 1e-14) return null
    const inv = 1 / det
    const sx = ox - p[a]!, sy = oy - p[a + 1]!, sz = oz - p[a + 2]!
    const u = inv * (sx * hx + sy * hy + sz * hz)
    if (u < 0 || u > 1) return null
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x
    const v = inv * (dx * qx + dy * qy + dz * qz)
    if (v < 0 || u + v > 1) return null
    return [inv * (e2x * qx + e2y * qy + e2z * qz), u, v]
  }

  private rayBox(node: number, ox: number, oy: number, oz: number, ix: number, iy: number, iz: number, tmin: number, tmax: number): number {
    const b = this.bounds
    const o = node * 6
    let t0 = (b[o]! - ox) * ix, t1 = (b[o + 3]! - ox) * ix
    if (t0 > t1) [t0, t1] = [t1, t0]
    let lo = Math.max(tmin, t0), hi = Math.min(tmax, t1)
    t0 = (b[o + 1]! - oy) * iy
    t1 = (b[o + 4]! - oy) * iy
    if (t0 > t1) [t0, t1] = [t1, t0]
    lo = Math.max(lo, t0)
    hi = Math.min(hi, t1)
    t0 = (b[o + 2]! - oz) * iz
    t1 = (b[o + 5]! - oz) * iz
    if (t0 > t1) [t0, t1] = [t1, t0]
    lo = Math.max(lo, t0)
    hi = Math.min(hi, t1)
    return lo <= hi ? lo : Infinity
  }

  private readonly stack = new Uint32Array(128)

  /** Triangles whose bounding box touches the sphere (candidates; callers test exactly if needed). */
  trianglesNearSphere(cx: number, cy: number, cz: number, r: number, out: number[] = []): number[] {
    out.length = 0
    if (!this.nodeCount) return out
    const stack = this.stack
    let sp = 0
    stack[sp++] = 0
    const b = this.bounds
    const p = this.positions
    const idx = this.indices
    while (sp) {
      const node = stack[--sp]!
      const o = node * 6
      // Squared distance from the center to the node box.
      let d = 0
      let v = cx < b[o]! ? b[o]! - cx : cx > b[o + 3]! ? cx - b[o + 3]! : 0
      d += v * v
      v = cy < b[o + 1]! ? b[o + 1]! - cy : cy > b[o + 4]! ? cy - b[o + 4]! : 0
      d += v * v
      v = cz < b[o + 2]! ? b[o + 2]! - cz : cz > b[o + 5]! ? cz - b[o + 5]! : 0
      d += v * v
      if (d > r * r) continue
      const count = this.nodes[node * 2 + 1]!
      const first = this.nodes[node * 2]!
      if (count) {
        for (let i = first; i < first + count; i++) {
          const t = this.order[i]!
          // Per-triangle box test.
          let dd = 0
          for (let a = 0; a < 3; a++) {
            const c = a === 0 ? cx : a === 1 ? cy : cz
            const q0 = p[idx[t * 3]! * 3 + a]!, q1 = p[idx[t * 3 + 1]! * 3 + a]!, q2 = p[idx[t * 3 + 2]! * 3 + a]!
            const lo = Math.min(q0, q1, q2), hi = Math.max(q0, q1, q2)
            const w = c < lo ? lo - c : c > hi ? c - hi : 0
            dd += w * w
          }
          if (dd <= r * r) out.push(t)
        }
      } else if (sp + 2 <= stack.length) {
        stack[sp++] = first
        stack[sp++] = first + 1
      }
    }
    return out
  }

  /** Closest hit with tmin < t < tmax (any = stop at the first hit, for occlusion). */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tmin: number, tmax: number, any = false): RayHit | null {
    if (!this.nodeCount) return null
    // An axis-parallel ray has a zero component: 1/0 = ∞ and 0 × ∞ = NaN would reject every box
    // whose face lies on the ray's origin plane. A tiny stand-in keeps the slab test exact.
    const ix = 1 / (dx || 1e-30), iy = 1 / (dy || 1e-30), iz = 1 / (dz || 1e-30)
    let best: RayHit | null = null
    let far = tmax
    const stack = this.stack
    let sp = 0
    stack[sp++] = 0
    while (sp) {
      const node = stack[--sp]!
      if (this.rayBox(node, ox, oy, oz, ix, iy, iz, tmin, far) === Infinity) continue
      const count = this.nodes[node * 2 + 1]!
      const first = this.nodes[node * 2]!
      if (count) {
        for (let i = first; i < first + count; i++) {
          const t = this.order[i]!
          const h = this.intersectTri(t, ox, oy, oz, dx, dy, dz)
          if (h && h[0] > tmin && h[0] < far) {
            far = h[0]
            best = { t: h[0], tri: t, u: h[1], v: h[2] }
            if (any) return best
          }
        }
      } else {
        // Near child last (popped first).
        const l = first
        const r = first + 1
        const dl = this.rayBox(l, ox, oy, oz, ix, iy, iz, tmin, far)
        const dr = this.rayBox(r, ox, oy, oz, ix, iy, iz, tmin, far)
        if (dl <= dr) {
          if (dr !== Infinity && sp < stack.length) stack[sp++] = r
          if (dl !== Infinity && sp < stack.length) stack[sp++] = l
        } else {
          if (dl !== Infinity && sp < stack.length) stack[sp++] = l
          if (dr !== Infinity && sp < stack.length) stack[sp++] = r
        }
      }
    }
    return best
  }
}
