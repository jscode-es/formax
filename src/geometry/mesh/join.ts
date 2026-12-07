import type { MeshData } from './mesh-data'
import { computeNormals } from './mesh-data'
import { mirrors, transformPositions, type Mat4 } from './transform'

/** One mesh to join and the matrix that takes its vertices into the result's space. */
export interface JoinPart {
  mesh: MeshData
  matrix: Mat4
}

/**
 * Joins several meshes into one (Modeling › Join). Every part is moved into the result's space
 * by its matrix; mirrored matrices flip the winding so faces keep pointing out. UVs, colours,
 * seams, polygroups and quads are kept (parts without them get neutral values). With
 * `weldDistance` > 0, vertices of different parts closer than it become one, so the pieces are
 * connected where they touch; vertices of the same part are never merged (UV seams stay open).
 */
export function joinMeshes(parts: readonly JoinPart[], weldDistance = 0): { mesh: MeshData; welded: number } {
  const vertexTotal = parts.reduce((n, p) => n + p.mesh.positions.length / 3, 0)
  const triTotal = parts.reduce((n, p) => n + p.mesh.indices.length / 3, 0)
  const anyUv = parts.some((p) => p.mesh.uvs?.length === (p.mesh.positions.length / 3) * 2)
  const anyColor = parts.some((p) => p.mesh.colors?.length === p.mesh.positions.length)
  const anyQuads = parts.some((p) => p.mesh.quads?.length === p.mesh.indices.length / 3)
  const anyGroups = parts.some((p) => p.mesh.polygroups?.length === p.mesh.indices.length / 3)

  const positions = new Float32Array(vertexTotal * 3)
  const normals = new Float32Array(vertexTotal * 3)
  const uvs = anyUv ? new Float32Array(vertexTotal * 2) : undefined
  const colors = anyColor ? new Float32Array(vertexTotal * 3).fill(1) : undefined
  const indices = new Uint32Array(triTotal * 3)
  const quads = anyQuads ? new Uint8Array(triTotal) : undefined
  const polygroups = anyGroups ? new Uint32Array(triTotal) : undefined
  const seams: number[] = []
  const owner = new Uint32Array(vertexTotal)

  let vBase = 0
  let tBase = 0
  let groupBase = 0
  parts.forEach((part, partIndex) => {
    const m = part.mesh
    const vc = m.positions.length / 3
    const tc = m.indices.length / 3
    positions.set(transformPositions(m.positions, part.matrix), vBase * 3)
    normals.set(transformNormals(m.normals?.length === m.positions.length ? m.normals : computeNormals(m), part.matrix), vBase * 3)
    if (uvs && m.uvs?.length === vc * 2) uvs.set(m.uvs, vBase * 2)
    if (colors && m.colors?.length === vc * 3) colors.set(m.colors, vBase * 3)
    owner.fill(partIndex, vBase, vBase + vc)
    const flip = mirrors(part.matrix)
    for (let t = 0; t < tc; t++) {
      const a = m.indices[t * 3]! + vBase
      const b = m.indices[t * 3 + 1]! + vBase
      const c = m.indices[t * 3 + 2]! + vBase
      const o = (tBase + t) * 3
      indices[o] = a
      indices[o + 1] = flip ? c : b
      indices[o + 2] = flip ? b : c
    }
    if (quads && m.quads?.length === tc) quads.set(m.quads, tBase)
    if (polygroups && m.polygroups?.length === tc) {
      let max = 0
      for (let t = 0; t < tc; t++) {
        polygroups[tBase + t] = m.polygroups[t]! + groupBase
        max = Math.max(max, m.polygroups[t]!)
      }
      groupBase += max + 1
    } else if (polygroups) {
      polygroups.fill(groupBase, tBase, tBase + tc)
      groupBase += 1
    }
    if (m.seams) for (const v of m.seams) seams.push(v + vBase)
    vBase += vc
    tBase += tc
  })

  const joined: MeshData = {
    positions,
    normals,
    indices,
    ...(uvs ? { uvs } : {}),
    ...(colors ? { colors } : {}),
    ...(quads ? { quads } : {}),
    ...(polygroups ? { polygroups } : {}),
    ...(seams.length ? { seams: Uint32Array.from(seams) } : {}),
  }
  if (!(weldDistance > 0) || parts.length < 2) return { mesh: joined, welded: 0 }
  return weldAcrossParts(joined, owner, weldDistance)
}

/** Normals through the inverse-transpose of the matrix's 3×3 part, renormalised. */
function transformNormals(n: Float32Array, m: Mat4): Float32Array {
  const a = m[0]!, b = m[4]!, c = m[8]!
  const d = m[1]!, e = m[5]!, f = m[9]!
  const g = m[2]!, h = m[6]!, i = m[10]!
  // Cofactor matrix = inverse-transpose × determinant (the scale cancels when renormalising).
  const c00 = e * i - f * h, c01 = -(d * i - f * g), c02 = d * h - e * g
  const c10 = -(b * i - c * h), c11 = a * i - c * g, c12 = -(a * h - b * g)
  const c20 = b * f - c * e, c21 = -(a * f - c * d), c22 = a * e - b * d
  const det = a * c00 + b * c01 + c * c02
  const sign = det < 0 ? -1 : 1
  const out = new Float32Array(n.length)
  for (let k = 0; k < n.length; k += 3) {
    const x = n[k]!, y = n[k + 1]!, z = n[k + 2]!
    let nx = c00 * x + c10 * y + c20 * z
    let ny = c01 * x + c11 * y + c21 * z
    let nz = c02 * x + c12 * y + c22 * z
    const len = Math.hypot(nx, ny, nz) || 1
    nx = (nx / len) * sign
    ny = (ny / len) * sign
    nz = (nz / len) * sign
    out[k] = nx
    out[k + 1] = ny
    out[k + 2] = nz
  }
  return out
}

/** Merges vertices of different parts within `distance`; drops triangles that collapse. */
function weldAcrossParts(mesh: MeshData, owner: Uint32Array, distance: number): { mesh: MeshData; welded: number } {
  const p = mesh.positions
  const count = p.length / 3
  const cell = Math.max(distance, 1e-9)
  const d2 = distance * distance
  const grid = new Map<string, number[]>()
  const remap = new Uint32Array(count)
  let welded = 0
  for (let v = 0; v < count; v++) {
    const x = p[v * 3]!, y = p[v * 3 + 1]!, z = p[v * 3 + 2]!
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell)
    let target = -1
    search: for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`)
          if (!bucket) continue
          for (const u of bucket) {
            if (owner[u] === owner[v]) continue
            const ex = p[u * 3]! - x, ey = p[u * 3 + 1]! - y, ez = p[u * 3 + 2]! - z
            if (ex * ex + ey * ey + ez * ez <= d2) {
              target = u
              break search
            }
          }
        }
    if (target >= 0) {
      remap[v] = target
      welded++
      continue
    }
    remap[v] = v
    const k = `${cx},${cy},${cz}`
    const bucket = grid.get(k)
    if (bucket) bucket.push(v)
    else grid.set(k, [v])
  }
  if (welded === 0) return { mesh, welded }

  // Compact: keep the vertices that are their own target, in order.
  const newIndex = new Int32Array(count).fill(-1)
  let kept = 0
  for (let v = 0; v < count; v++) if (remap[v] === v) newIndex[v] = kept++
  const pick = (src: Float32Array | undefined, size: number) => {
    if (!src) return undefined
    const out = new Float32Array(kept * size)
    for (let v = 0; v < count; v++) if (newIndex[v]! >= 0) for (let k = 0; k < size; k++) out[newIndex[v]! * size + k] = src[v * size + k]!
    return out
  }
  const map = (v: number) => newIndex[remap[v]!]!
  const tris: number[] = []
  const keptTris: number[] = []
  const tc = mesh.indices.length / 3
  for (let t = 0; t < tc; t++) {
    const a = map(mesh.indices[t * 3]!), b = map(mesh.indices[t * 3 + 1]!), c = map(mesh.indices[t * 3 + 2]!)
    if (a === b || b === c || a === c) continue
    tris.push(a, b, c)
    keptTris.push(t)
  }
  const perTri = <T extends Uint8Array | Uint32Array>(src: T | undefined, make: (n: number) => T): T | undefined => {
    if (!src) return undefined
    const out = make(keptTris.length)
    keptTris.forEach((t, i) => (out[i] = src[t]!))
    return out
  }
  const seams: number[] = []
  if (mesh.seams) for (let k = 0; k + 1 < mesh.seams.length; k += 2) {
    const a = map(mesh.seams[k]!), b = map(mesh.seams[k + 1]!)
    if (a !== b) seams.push(a, b)
  }
  // A dropped triangle breaks a quad pair: clear both halves when they are no longer adjacent.
  const quads = perTri(mesh.quads, (n) => new Uint8Array(n))
  if (quads && keptTris.length !== tc) {
    for (let i = 0; i < keptTris.length; i++) if (quads[i] && keptTris[i + 1] !== keptTris[i]! + 1) quads[i] = 0
  }
  const out: MeshData = {
    positions: pick(p, 3)!,
    indices: Uint32Array.from(tris),
    ...(mesh.uvs ? { uvs: pick(mesh.uvs, 2) } : {}),
    ...(mesh.colors ? { colors: pick(mesh.colors, 3) } : {}),
    ...(quads ? { quads } : {}),
    ...(mesh.polygroups ? { polygroups: perTri(mesh.polygroups, (n) => new Uint32Array(n)) } : {}),
    ...(seams.length ? { seams: Uint32Array.from(seams) } : {}),
  }
  // Each kept vertex keeps its own normal, so hard edges of the parts stay hard.
  if (mesh.normals) out.normals = pick(mesh.normals, 3)
  return { mesh: out, welded }
}
