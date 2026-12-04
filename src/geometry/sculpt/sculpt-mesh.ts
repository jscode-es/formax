/**
 * Welded, adjacency-indexed triangle mesh for sculpting (ADR 0007). Pure TS: typed arrays
 * modified in place, never stored in React state or in the immutable document.
 */

export interface SculptMesh {
  vertexCount: number
  triangleCount: number
  /** xyz per welded vertex — modified in place by brushes. */
  positions: Float32Array
  /** xyz per welded vertex (unit length). */
  normals: Float32Array
  /** 0 = free, 1 = fully protected. */
  mask: Float32Array
  /** Linear RGB per welded vertex (vertex painting, B9.5); white when the mesh had none. */
  colors: Float32Array
  /** The source mesh had colours or the paint brush was used: write them back. */
  hasColors: boolean
  /** 3 welded vertex indices per triangle. */
  indices: Uint32Array
  /** Vertex → triangles (CSR): triangles of v are vtList[vtOffsets[v] .. vtOffsets[v+1]). */
  vtOffsets: Uint32Array
  vtList: Uint32Array
  /** Vertex → neighbour vertices (CSR). */
  vvOffsets: Uint32Array
  vvList: Uint32Array
  /** Source vertex → welded vertex, to write the result back to the original layout (UV seams). */
  sourceToWelded: Uint32Array
  /** Welded triangle → source triangle (degenerate source triangles are dropped). */
  triSource: Uint32Array
}

/**
 * Builds a sculpt mesh. Vertices at exactly the same position (UV or normal seams) are welded so
 * brushes never tear the surface; `sourceToWelded` maps the original vertices back.
 */
export function buildSculptMesh(sourcePositions: Float32Array, sourceIndices: Uint32Array, sourceColors?: Float32Array): SculptMesh {
  const sourceCount = sourcePositions.length / 3
  const sourceToWelded = new Uint32Array(sourceCount)
  // Open-addressing hash on the exact float bits (typed arrays: no per-vertex objects).
  const bits = new Uint32Array(sourcePositions.buffer, sourcePositions.byteOffset, sourceCount * 3)
  let size = 1
  while (size < sourceCount * 2) size <<= 1
  const table = new Int32Array(size).fill(-1)
  const weldedFrom = new Uint32Array(sourceCount)
  let weldedCount = 0
  for (let i = 0; i < sourceCount; i++) {
    const x = bits[i * 3]!
    const y = bits[i * 3 + 1]!
    const z = bits[i * 3 + 2]!
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1)
    for (;;) {
      const w = table[h]!
      if (w < 0) {
        table[h] = weldedCount
        weldedFrom[weldedCount] = i
        sourceToWelded[i] = weldedCount++
        break
      }
      const j = weldedFrom[w]! * 3
      if (bits[j] === x && bits[j + 1] === y && bits[j + 2] === z) {
        sourceToWelded[i] = w
        break
      }
      h = (h + 1) & (size - 1)
    }
  }
  const positions = new Float32Array(weldedCount * 3)
  for (let w = 0; w < weldedCount; w++) positions.set(sourcePositions.subarray(weldedFrom[w]! * 3, weldedFrom[w]! * 3 + 3), w * 3)

  // Drop triangles that became degenerate after welding.
  const indices = new Uint32Array(sourceIndices.length)
  const triSource = new Uint32Array(sourceIndices.length / 3)
  let n = 0
  for (let t = 0; t < sourceIndices.length; t += 3) {
    const a = sourceToWelded[sourceIndices[t]!]!
    const b = sourceToWelded[sourceIndices[t + 1]!]!
    const c = sourceToWelded[sourceIndices[t + 2]!]!
    if (a !== b && b !== c && a !== c) {
      triSource[n / 3] = t / 3
      indices[n++] = a
      indices[n++] = b
      indices[n++] = c
    }
  }
  const mesh = finishSculptMesh(positions, n === indices.length ? indices : indices.slice(0, n), sourceToWelded, triSource.slice(0, n / 3))
  if (sourceColors && sourceColors.length === sourcePositions.length) {
    // Welded vertices take the colour of the first source vertex at that position.
    for (let w = 0; w < weldedCount; w++) mesh.colors.set(sourceColors.subarray(weldedFrom[w]! * 3, weldedFrom[w]! * 3 + 3), w * 3)
    mesh.hasColors = true
  }
  return mesh
}

/** Builds adjacency and normals for already-welded data. */
export function finishSculptMesh(positions: Float32Array, indices: Uint32Array, sourceToWelded?: Uint32Array, triSource?: Uint32Array): SculptMesh {
  const vertexCount = positions.length / 3
  const triangleCount = indices.length / 3

  const vtOffsets = new Uint32Array(vertexCount + 1)
  for (let i = 0; i < indices.length; i++) vtOffsets[indices[i]! + 1]!++
  for (let v = 0; v < vertexCount; v++) vtOffsets[v + 1]! += vtOffsets[v]!
  const vtList = new Uint32Array(indices.length)
  const fill = vtOffsets.slice(0, vertexCount)
  for (let t = 0; t < triangleCount; t++) {
    for (let k = 0; k < 3; k++) {
      const v = indices[t * 3 + k]!
      vtList[fill[v]!++] = t
    }
  }

  // Neighbours: unique vertices of the incident triangles (two passes: count, then fill).
  const scratch = new Int32Array(vertexCount).fill(-1)
  const vvOffsets = new Uint32Array(vertexCount + 1)
  const forEachNeighbour = (v: number, fn: (u: number) => void) => {
    for (let i = vtOffsets[v]!; i < vtOffsets[v + 1]!; i++) {
      const t = vtList[i]! * 3
      for (let k = 0; k < 3; k++) {
        const u = indices[t + k]!
        if (u !== v && scratch[u] !== v) {
          scratch[u] = v
          fn(u)
        }
      }
    }
  }
  for (let v = 0; v < vertexCount; v++) {
    let c = 0
    forEachNeighbour(v, () => c++)
    vvOffsets[v + 1] = vvOffsets[v]! + c
  }
  scratch.fill(-1)
  const vvList = new Uint32Array(vvOffsets[vertexCount]!)
  for (let v = 0; v < vertexCount; v++) {
    let at = vvOffsets[v]!
    forEachNeighbour(v, (u) => {
      vvList[at++] = u
    })
  }

  const mesh: SculptMesh = {
    vertexCount,
    triangleCount,
    positions,
    normals: new Float32Array(positions.length),
    mask: new Float32Array(vertexCount),
    colors: new Float32Array(vertexCount * 3).fill(1),
    hasColors: false,
    indices,
    vtOffsets,
    vtList,
    vvOffsets,
    vvList,
    sourceToWelded: sourceToWelded ?? identity(vertexCount),
    triSource: triSource ?? identity(triangleCount),
  }
  updateNormals(mesh, null)
  return mesh
}

function identity(n: number): Uint32Array {
  const a = new Uint32Array(n)
  for (let i = 0; i < n; i++) a[i] = i
  return a
}

/** Area-weighted normal of one vertex from its incident triangles. */
function vertexNormal(m: SculptMesh, v: number, out: Float32Array): void {
  const p = m.positions
  const idx = m.indices
  let nx = 0
  let ny = 0
  let nz = 0
  for (let i = m.vtOffsets[v]!; i < m.vtOffsets[v + 1]!; i++) {
    const t = m.vtList[i]! * 3
    const a = idx[t]! * 3
    const b = idx[t + 1]! * 3
    const c = idx[t + 2]! * 3
    const ux = p[b]! - p[a]!
    const uy = p[b + 1]! - p[a + 1]!
    const uz = p[b + 2]! - p[a + 2]!
    const wx = p[c]! - p[a]!
    const wy = p[c + 1]! - p[a + 1]!
    const wz = p[c + 2]! - p[a + 2]!
    nx += uy * wz - uz * wy
    ny += uz * wx - ux * wz
    nz += ux * wy - uy * wx
  }
  const len = Math.hypot(nx, ny, nz) || 1
  out[v * 3] = nx / len
  out[v * 3 + 1] = ny / len
  out[v * 3 + 2] = nz / len
}

/**
 * Recomputes normals of the given vertices and of their neighbours (whose incident faces moved).
 * `verts = null` recomputes everything.
 */
export function updateNormals(m: SculptMesh, verts: Uint32Array | null, stamp?: Uint32Array, stampId = 0, changed?: number[]): void {
  if (!verts) {
    for (let v = 0; v < m.vertexCount; v++) vertexNormal(m, v, m.normals)
    return
  }
  const seen = stamp ?? new Uint32Array(m.vertexCount)
  const id = stamp ? stampId : 1
  for (let i = 0; i < verts.length; i++) {
    const v = verts[i]!
    if (seen[v] !== id) {
      seen[v] = id
      vertexNormal(m, v, m.normals)
      changed?.push(v)
    }
    for (let j = m.vvOffsets[v]!; j < m.vvOffsets[v + 1]!; j++) {
      const u = m.vvList[j]!
      if (seen[u] !== id) {
        seen[u] = id
        vertexNormal(m, u, m.normals)
        changed?.push(u)
      }
    }
  }
}

/** Writes the welded positions back to the original vertex layout. */
export function toSourcePositions(m: SculptMesh): Float32Array {
  const map = m.sourceToWelded
  const out = new Float32Array(map.length * 3)
  for (let i = 0; i < map.length; i++) {
    const w = map[i]! * 3
    out[i * 3] = m.positions[w]!
    out[i * 3 + 1] = m.positions[w + 1]!
    out[i * 3 + 2] = m.positions[w + 2]!
  }
  return out
}

/** Welded colours in the original vertex layout. */
export function toSourceColors(m: SculptMesh): Float32Array {
  const map = m.sourceToWelded
  const out = new Float32Array(map.length * 3)
  for (let i = 0; i < map.length; i++) out.set(m.colors.subarray(map[i]! * 3, map[i]! * 3 + 3), i * 3)
  return out
}

/** Welded normals in the original vertex layout. */
export function toSourceNormals(m: SculptMesh): Float32Array {
  const map = m.sourceToWelded
  const out = new Float32Array(map.length * 3)
  for (let i = 0; i < map.length; i++) {
    const w = map[i]! * 3
    out[i * 3] = m.normals[w]!
    out[i * 3 + 1] = m.normals[w + 1]!
    out[i * 3 + 2] = m.normals[w + 2]!
  }
  return out
}
