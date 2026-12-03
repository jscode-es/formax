import { computeNormals, type MeshData } from './mesh/mesh-data'
import { mergeByDistance } from './mesh/ops'

/** Non-destructive modifiers stored on mesh nodes and evaluated for display/export. */
export type Modifier =
  | { id: string; type: 'mirror'; enabled: boolean; axis: 'x' | 'y' | 'z' }
  | { id: string; type: 'subdivision'; enabled: boolean; levels: number }

export type ModifierType = Modifier['type']

const AXIS = { x: 0, y: 1, z: 2 } as const

/** Mirrors the mesh across the object's local plane and welds the seam. */
export function mirror(mesh: MeshData, axis: 'x' | 'y' | 'z'): MeshData {
  const k = AXIS[axis]
  const n = mesh.positions.length / 3
  const positions = new Float32Array(n * 6)
  positions.set(mesh.positions)
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) positions[(n + i) * 3 + a] = mesh.positions[i * 3 + a]! * (a === k ? -1 : 1)
  }
  const uvs = mesh.uvs ? new Float32Array(n * 4) : undefined
  if (uvs && mesh.uvs) {
    uvs.set(mesh.uvs)
    uvs.set(mesh.uvs, n * 2)
  }
  const tri = mesh.indices.length
  const indices = new Uint32Array(tri * 2)
  indices.set(mesh.indices)
  for (let t = 0; t < tri; t += 3) {
    // Reverse winding so mirrored faces still point outwards.
    indices[tri + t] = mesh.indices[t]! + n
    indices[tri + t + 1] = mesh.indices[t + 2]! + n
    indices[tri + t + 2] = mesh.indices[t + 1]! + n
  }
  const merged = mergeByDistance({ positions, ...(uvs ? { uvs } : {}), indices }, 1e-4).mesh
  return { ...merged, normals: computeNormals(merged) }
}

/** One level of Loop subdivision (smooth, triangles). The input is welded first. */
export function loopSubdivide(input: MeshData): MeshData {
  const mesh = mergeByDistance(input, 1e-6).mesh
  const P = mesh.positions
  const UV = mesh.uvs
  const I = mesh.indices
  const n = P.length / 3

  // Edge → opposite vertices; vertex → neighbours.
  const edgeOpp = new Map<string, number[]>()
  const neighbours: Set<number>[] = Array.from({ length: n }, () => new Set())
  const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a).toString()
  for (let t = 0; t < I.length; t += 3) {
    const tri = [I[t]!, I[t + 1]!, I[t + 2]!]
    for (let e = 0; e < 3; e++) {
      const a = tri[e]!, b = tri[(e + 1) % 3]!, c = tri[(e + 2) % 3]!
      const k = key(a, b)
      const list = edgeOpp.get(k)
      if (list) list.push(c)
      else edgeOpp.set(k, [c])
      neighbours[a]!.add(b)
      neighbours[b]!.add(a)
    }
  }
  const boundaryNeighbours = (v: number) => [...neighbours[v]!].filter((w) => edgeOpp.get(key(v, w))!.length === 1)

  const outP: number[] = []
  const outUV: number[] = []
  // Even (original) vertices.
  for (let v = 0; v < n; v++) {
    const bn = boundaryNeighbours(v)
    const px = P[v * 3]!, py = P[v * 3 + 1]!, pz = P[v * 3 + 2]!
    if (bn.length >= 2) {
      const [a, b] = bn as [number, number]
      outP.push(0.75 * px + 0.125 * (P[a * 3]! + P[b * 3]!), 0.75 * py + 0.125 * (P[a * 3 + 1]! + P[b * 3 + 1]!), 0.75 * pz + 0.125 * (P[a * 3 + 2]! + P[b * 3 + 2]!))
    } else {
      const ns = [...neighbours[v]!]
      const k = ns.length
      const beta = k === 3 ? 3 / 16 : 3 / (8 * Math.max(k, 1))
      let sx = 0, sy = 0, sz = 0
      for (const w of ns) {
        sx += P[w * 3]!
        sy += P[w * 3 + 1]!
        sz += P[w * 3 + 2]!
      }
      outP.push((1 - k * beta) * px + beta * sx, (1 - k * beta) * py + beta * sy, (1 - k * beta) * pz + beta * sz)
    }
    if (UV) outUV.push(UV[v * 2]!, UV[v * 2 + 1]!)
  }
  // Odd (edge) vertices.
  const edgeVertex = new Map<string, number>()
  const odd = (a: number, b: number) => {
    const k = key(a, b)
    let idx = edgeVertex.get(k)
    if (idx !== undefined) return idx
    const opp = edgeOpp.get(k)!
    idx = outP.length / 3
    for (let c = 0; c < 3; c++) {
      const mid = P[a * 3 + c]! + P[b * 3 + c]!
      outP.push(opp.length === 2 ? 0.375 * mid + 0.125 * (P[opp[0]! * 3 + c]! + P[opp[1]! * 3 + c]!) : 0.5 * mid)
    }
    if (UV) outUV.push((UV[a * 2]! + UV[b * 2]!) / 2, (UV[a * 2 + 1]! + UV[b * 2 + 1]!) / 2)
    edgeVertex.set(k, idx)
    return idx
  }
  const outI: number[] = []
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t]!, b = I[t + 1]!, c = I[t + 2]!
    const ab = odd(a, b), bc = odd(b, c), ca = odd(c, a)
    outI.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
  }
  const result: MeshData = { positions: new Float32Array(outP), ...(UV ? { uvs: new Float32Array(outUV) } : {}), indices: new Uint32Array(outI) }
  return { ...result, normals: computeNormals(result) }
}

/** Max triangles a subdivision may produce (protects the UI from runaway levels). */
export const SUBDIVISION_TRIANGLE_LIMIT = 2_000_000

export function evaluateModifiers(mesh: MeshData, modifiers: readonly Modifier[] | undefined): MeshData {
  let out = mesh
  for (const m of modifiers ?? []) {
    if (!m.enabled) continue
    if (m.type === 'mirror') out = mirror(out, m.axis)
    else {
      for (let l = 0; l < Math.min(4, Math.max(0, Math.round(m.levels))); l++) {
        if ((out.indices.length / 3) * 4 > SUBDIVISION_TRIANGLE_LIMIT) break
        out = loopSubdivide(out)
      }
    }
  }
  return out
}
