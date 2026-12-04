/**
 * Least squares conformal maps (Lévy et al. 2002), pure TS: flattens a disk-like patch with as
 * little angle distortion as possible. Two vertices are pinned; the rest is the least squares
 * solution of the per-triangle conformality equations, solved with conjugate gradients on the
 * normal equations (sparse, matrix-free, Jacobi-preconditioned).
 */

/**
 * `positions` (xyz per local vertex) and `tris` (3 local indices per triangle) of one patch.
 * Returns uv per vertex, or null when the patch cannot be flattened (degenerate).
 */
export function lscm(positions: Float64Array, tris: Uint32Array, pins: [number, number]): Float64Array | null {
  const n = positions.length / 3
  const tc = tris.length / 3
  if (n < 3 || tc < 1 || pins[0] === pins[1]) return null
  // Per triangle: the 2 equations' coefficients for its 3 vertices (a_j, b_j), scaled by 1/sqrt(area).
  const coef = new Float64Array(tc * 6)
  let used = 0
  for (let t = 0; t < tc; t++) {
    const i0 = tris[t * 3]!, i1 = tris[t * 3 + 1]!, i2 = tris[t * 3 + 2]!
    const P = (i: number) => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]
    const p0 = P(i0), p1 = P(i1), p2 = P(i2)
    const e1 = [p1[0]! - p0[0]!, p1[1]! - p0[1]!, p1[2]! - p0[2]!]
    const e2 = [p2[0]! - p0[0]!, p2[1]! - p0[1]!, p2[2]! - p0[2]!]
    const l1 = Math.hypot(e1[0]!, e1[1]!, e1[2]!)
    const nx = e1[1]! * e2[2]! - e1[2]! * e2[1]!, ny = e1[2]! * e2[0]! - e1[0]! * e2[2]!, nz = e1[0]! * e2[1]! - e1[1]! * e2[0]!
    const area2 = Math.hypot(nx, ny, nz)
    if (l1 < 1e-12 || area2 < 1e-14) continue
    // Local 2D frame: p0 at the origin, p1 on +x.
    const x1 = l1
    const x2 = (e2[0]! * e1[0]! + e2[1]! * e1[1]! + e2[2]! * e1[2]!) / l1
    const y2 = area2 / l1
    const q = [[0, 0], [x1, 0], [x2, y2]] as const
    const s = 1 / Math.sqrt(area2)
    for (let j = 0; j < 3; j++) {
      // W_j = q_{j+2} − q_{j+1} (complex)
      const a = q[(j + 2) % 3]![0] - q[(j + 1) % 3]![0]
      const b = q[(j + 2) % 3]![1] - q[(j + 1) % 3]![1]
      coef[t * 6 + j * 2] = a * s
      coef[t * 6 + j * 2 + 1] = b * s
    }
    used++
  }
  if (!used) return null
  // Unknowns: u then v of each vertex; pinned ones are fixed.
  const fixed = new Float64Array(2 * n)
  const isPinned = new Uint8Array(n)
  isPinned[pins[0]] = 1
  isPinned[pins[1]] = 1
  const a = pins[0] * 3, b = pins[1] * 3
  const d = Math.hypot(positions[a]! - positions[b]!, positions[a + 1]! - positions[b + 1]!, positions[a + 2]! - positions[b + 2]!)
  fixed[pins[0]] = 0
  fixed[n + pins[0]] = 0
  fixed[pins[1]] = d || 1
  fixed[n + pins[1]] = 0

  // y = A x  (two rows per triangle), then A^T y.
  const rows = new Float64Array(tc * 2)
  const applyA = (x: Float64Array) => {
    for (let t = 0; t < tc; t++) {
      let re = 0, im = 0
      for (let j = 0; j < 3; j++) {
        const v = tris[t * 3 + j]!
        const cj = coef[t * 6 + j * 2]!, dj = coef[t * 6 + j * 2 + 1]!
        const u = x[v]!, w = x[n + v]!
        re += cj * u - dj * w
        im += dj * u + cj * w
      }
      rows[t * 2] = re
      rows[t * 2 + 1] = im
    }
  }
  const applyAt = (out: Float64Array) => {
    out.fill(0)
    for (let t = 0; t < tc; t++) {
      const re = rows[t * 2]!, im = rows[t * 2 + 1]!
      for (let j = 0; j < 3; j++) {
        const v = tris[t * 3 + j]!
        const cj = coef[t * 6 + j * 2]!, dj = coef[t * 6 + j * 2 + 1]!
        out[v]! += cj * re + dj * im
        out[n + v]! += -dj * re + cj * im
      }
    }
  }
  const zeroPinned = (x: Float64Array) => {
    for (let v = 0; v < n; v++) if (isPinned[v]) x[v] = x[n + v] = 0
  }
  // Right-hand side: −A^T A x_fixed (restricted to free unknowns).
  const rhs = new Float64Array(2 * n)
  applyA(fixed)
  applyAt(rhs)
  for (let i = 0; i < rhs.length; i++) rhs[i] = -rhs[i]!
  zeroPinned(rhs)
  // Conjugate gradients on (A^T A) x = rhs over the free unknowns.
  const x = new Float64Array(2 * n)
  // Start from a planar projection (along the patch's main normal) for faster convergence.
  initialGuess(positions, tris, x, n)
  zeroPinned(x)
  const Ax = new Float64Array(2 * n)
  const mul = (src: Float64Array, out: Float64Array) => {
    applyA(src)
    applyAt(out)
    zeroPinned(out)
  }
  mul(x, Ax)
  // Jacobi preconditioner: the diagonal of AᵀA (same for u and v of a vertex).
  const diag = new Float64Array(n)
  for (let t = 0; t < tc; t++) {
    for (let j = 0; j < 3; j++) {
      const cj = coef[t * 6 + j * 2]!, dj = coef[t * 6 + j * 2 + 1]!
      diag[tris[t * 3 + j]!]! += cj * cj + dj * dj
    }
  }
  const inv = new Float64Array(2 * n)
  for (let v = 0; v < n; v++) inv[v] = inv[n + v] = isPinned[v] || diag[v]! <= 0 ? 0 : 1 / diag[v]!
  const r = new Float64Array(2 * n)
  for (let i = 0; i < r.length; i++) r[i] = rhs[i]! - Ax[i]!
  const z = new Float64Array(2 * n)
  for (let i = 0; i < z.length; i++) z[i] = r[i]! * inv[i]!
  const p = Float64Array.from(z)
  const Ap = new Float64Array(2 * n)
  let rz = dotv(r, z)
  const rhsNorm = Math.max(Math.sqrt(dotv(rhs, rhs)), 1e-30)
  const maxIter = Math.min(5000, 100 + 4 * Math.ceil(Math.sqrt(n)) * 10)
  for (let it = 0; it < maxIter; it++) {
    if (Math.sqrt(dotv(r, r)) < 1e-7 * rhsNorm) break
    mul(p, Ap)
    const pAp = dotv(p, Ap)
    if (!(pAp > 0)) break
    const alpha = rz / pAp
    for (let i = 0; i < x.length; i++) {
      x[i]! += alpha * p[i]!
      r[i]! -= alpha * Ap[i]!
    }
    for (let i = 0; i < z.length; i++) z[i] = r[i]! * inv[i]!
    const rzNew = dotv(r, z)
    const beta = rzNew / rz
    rz = rzNew
    for (let i = 0; i < p.length; i++) p[i] = z[i]! + beta * p[i]!
  }
  const uv = new Float64Array(n * 2)
  for (let v = 0; v < n; v++) {
    uv[v * 2] = isPinned[v] ? fixed[v]! : x[v]!
    uv[v * 2 + 1] = isPinned[v] ? fixed[n + v]! : x[n + v]!
    if (!Number.isFinite(uv[v * 2]!) || !Number.isFinite(uv[v * 2 + 1]!)) return null
  }
  return uv
}

function dotv(a: Float64Array, b: Float64Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!
  return s
}

/** Planar projection along the area-weighted normal (u into x[0..n), v into x[n..2n)). */
function initialGuess(p: Float64Array, tris: Uint32Array, x: Float64Array, n: number): void {
  let nx = 0, ny = 0, nz = 0
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t]! * 3, b = tris[t + 1]! * 3, c = tris[t + 2]! * 3
    const e1 = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!]
    const e2 = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]
    nx += e1[1]! * e2[2]! - e1[2]! * e2[1]!
    ny += e1[2]! * e2[0]! - e1[0]! * e2[2]!
    nz += e1[0]! * e2[1]! - e1[1]! * e2[0]!
  }
  const l = Math.hypot(nx, ny, nz) || 1
  const N = [nx / l, ny / l, nz / l]
  const H = Math.abs(N[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  let U = [H[1]! * N[2]! - H[2]! * N[1]!, H[2]! * N[0]! - H[0]! * N[2]!, H[0]! * N[1]! - H[1]! * N[0]!]
  const ul = Math.hypot(U[0]!, U[1]!, U[2]!) || 1
  U = U.map((c) => c / ul)
  const V = [N[1]! * U[2]! - N[2]! * U[1]!, N[2]! * U[0]! - N[0]! * U[2]!, N[0]! * U[1]! - N[1]! * U[0]!]
  for (let v = 0; v < n; v++) {
    x[v] = p[v * 3]! * U[0]! + p[v * 3 + 1]! * U[1]! + p[v * 3 + 2]! * U[2]!
    x[n + v] = p[v * 3]! * V[0]! + p[v * 3 + 1]! * V[1]! + p[v * 3 + 2]! * V[2]!
  }
}
