/**
 * Minimal OBJ text for exchanging meshes with external tools (quad remesher, B10.2): positions
 * and faces only. Pure TS.
 */
import type { MeshData } from './mesh-data'

export function meshToObj(mesh: Pick<MeshData, 'positions' | 'indices'>): Uint8Array {
  const p = mesh.positions
  const t = mesh.indices
  const lines: string[] = []
  for (let i = 0; i < p.length; i += 3) lines.push(`v ${p[i]} ${p[i + 1]} ${p[i + 2]}`)
  for (let i = 0; i < t.length; i += 3) lines.push(`f ${t[i]! + 1} ${t[i + 1]! + 1} ${t[i + 2]! + 1}`)
  return new TextEncoder().encode(lines.join('\n') + '\n')
}

export interface ObjMesh {
  positions: Float32Array
  /** Triangles (polygons fan-split). */
  indices: Uint32Array
  /** MeshData.quads for the file's quads (each one became two consecutive triangles). */
  quadFlags: Uint8Array
  /** Faces in the file by vertex count (e.g. how many quads). */
  quads: number
  triangles: number
  others: number
}

/** Parses positions and faces (any polygon, "v/vt/vn" tokens, negative indices). */
export function objToMesh(bytes: Uint8Array): ObjMesh {
  const text = new TextDecoder().decode(bytes)
  const pos: number[] = []
  const idx: number[] = []
  const flags: number[] = []
  let quads = 0, triangles = 0, others = 0
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('v ')) {
      const [, x, y, z] = line.split(/\s+/)
      pos.push(Number(x), Number(y), Number(z))
    } else if (line.startsWith('f ')) {
      const n = pos.length / 3
      const vs = line.split(/\s+/).slice(1).map((tok) => {
        const i = Number.parseInt(tok.split('/')[0]!, 10)
        return i < 0 ? n + i : i - 1
      })
      if (vs.length < 3 || vs.some((v) => !(v >= 0 && v < n))) continue
      if (vs.length === 3) triangles++
      else if (vs.length === 4) quads++
      else others++
      for (let k = 1; k + 1 < vs.length; k++) {
        idx.push(vs[0]!, vs[k]!, vs[k + 1]!)
        flags.push(vs.length === 4 && k === 1 ? 1 : 0)
      }
    }
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx), quadFlags: Uint8Array.from(flags), quads, triangles, others }
}
