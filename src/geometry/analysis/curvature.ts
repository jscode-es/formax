/**
 * Curvature (B9): a signed value per vertex, + on convex edges and bumps, − in cavities and
 * creases, scaled to −1..1 by a robust maximum (the 95th percentile, so a few spikes do not
 * flatten the rest). Vertices are welded by position first, so UV seams do not show.
 * Used as a paint mask (paint only on edges / in cavities) and baked to a texture.
 */

export interface CurvatureInput {
  positions: Float32Array
  indices: Uint32Array
}

export function vertexCurvature(mesh: CurvatureInput): Float32Array {
  const { positions, indices } = mesh
  const n = positions.length / 3
  // Weld by quantized position (tolerance relative to the model size).
  let min = Infinity, max = -Infinity
  for (let i = 0; i < positions.length; i++) {
    min = Math.min(min, positions[i]!)
    max = Math.max(max, positions[i]!)
  }
  const q = Math.max(1e-9, (max - min) * 1e-6)
  const weld = new Int32Array(n)
  const keys = new Map<string, number>()
  let count = 0
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(positions[i * 3]! / q)},${Math.round(positions[i * 3 + 1]! / q)},${Math.round(positions[i * 3 + 2]! / q)}`
    let w = keys.get(k)
    if (w === undefined) {
      w = count++
      keys.set(k, w)
    }
    weld[i] = w
  }
  const p = new Float64Array(count * 3)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[weld[i]! * 3 + k] = positions[i * 3 + k]!
  // Area-weighted normals on the welded mesh.
  const nrm = new Float64Array(count * 3)
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = weld[indices[t]!]!, b = weld[indices[t + 1]!]!, c = weld[indices[t + 2]!]!
    const ux = p[b * 3]! - p[a * 3]!, uy = p[b * 3 + 1]! - p[a * 3 + 1]!, uz = p[b * 3 + 2]! - p[a * 3 + 2]!
    const vx = p[c * 3]! - p[a * 3]!, vy = p[c * 3 + 1]! - p[a * 3 + 1]!, vz = p[c * 3 + 2]! - p[a * 3 + 2]!
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    for (const v of [a, b, c]) {
      nrm[v * 3] = nrm[v * 3]! + nx
      nrm[v * 3 + 1] = nrm[v * 3 + 1]! + ny
      nrm[v * 3 + 2] = nrm[v * 3 + 2]! + nz
    }
  }
  for (let v = 0; v < count; v++) {
    const l = Math.hypot(nrm[v * 3]!, nrm[v * 3 + 1]!, nrm[v * 3 + 2]!) || 1
    for (let k = 0; k < 3; k++) nrm[v * 3 + k] = nrm[v * 3 + k]! / l
  }
  // Per edge: how fast the normal turns along it, signed (+ when the normals spread = convex).
  const sum = new Float64Array(count)
  const deg = new Uint32Array(count)
  const seen = new Set<number>()
  const edge = (a: number, b: number) => {
    if (a === b) return
    const key = a < b ? a * count + b : b * count + a
    if (seen.has(key)) return
    seen.add(key)
    const dx = p[a * 3]! - p[b * 3]!, dy = p[a * 3 + 1]! - p[b * 3 + 1]!, dz = p[a * 3 + 2]! - p[b * 3 + 2]!
    const len2 = dx * dx + dy * dy + dz * dz
    if (len2 < 1e-30) return
    const k = ((nrm[a * 3]! - nrm[b * 3]!) * dx + (nrm[a * 3 + 1]! - nrm[b * 3 + 1]!) * dy + (nrm[a * 3 + 2]! - nrm[b * 3 + 2]!) * dz) / Math.sqrt(len2)
    sum[a] = sum[a]! + k
    sum[b] = sum[b]! + k
    deg[a]!++
    deg[b]!++
  }
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = weld[indices[t]!]!, b = weld[indices[t + 1]!]!, c = weld[indices[t + 2]!]!
    edge(a, b)
    edge(b, c)
    edge(c, a)
  }
  const welded = new Float64Array(count)
  for (let v = 0; v < count; v++) welded[v] = deg[v] ? sum[v]! / deg[v]! : 0
  const abs = Array.from(welded, Math.abs).sort((x, y) => x - y)
  const scale = abs.length ? abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.95))]! || abs[abs.length - 1]! || 1 : 1
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.max(-1, Math.min(1, welded[weld[i]!]! / scale))
  return out
}

/**
 * Paint mask from curvature: 'convex' keeps edges and bumps, 'concave' keeps cavities. `sharpness`
 * (≥ 1) narrows the mask to the strongest curvature.
 */
export function curvatureMask(curvature: Float32Array, mode: 'convex' | 'concave', sharpness = 1): Float32Array {
  const sign = mode === 'convex' ? 1 : -1
  const g = Math.max(0.1, sharpness)
  const out = new Float32Array(curvature.length)
  for (let i = 0; i < curvature.length; i++) out[i] = Math.pow(Math.max(0, sign * curvature[i]!), g)
  return out
}

/**
 * Rasterizes a per-vertex value (−1..1) over the UV layout into a grey RGBA image (mid grey = 0)
 * and the mask of texels covered by a triangle. Row 0 = v 0, like the other baked maps.
 */
export function rasterCurvature(uvs: Float32Array, indices: Uint32Array, values: Float32Array, size: number): { rgba: Uint8ClampedArray; mask: Uint8Array } {
  const rgba = new Uint8ClampedArray(size * size * 4)
  const mask = new Uint8Array(size * size)
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!
    const ax = uvs[a * 2]! * size, ay = uvs[a * 2 + 1]! * size
    const bx = uvs[b * 2]! * size, by = uvs[b * 2 + 1]! * size
    const cx = uvs[c * 2]! * size, cy = uvs[c * 2 + 1]! * size
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    if (Math.abs(area) < 1e-12) continue
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)))
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5
        const w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area
        const w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area
        const w2 = 1 - w0 - w1
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue
        const v = w0 * values[a]! + w1 * values[b]! + w2 * values[c]!
        const i = y * size + x
        const g = Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, v)))
        rgba[i * 4] = g
        rgba[i * 4 + 1] = g
        rgba[i * 4 + 2] = g
        rgba[i * 4 + 3] = 255
        mask[i] = 1
      }
    }
  }
  return { rgba, mask }
}
