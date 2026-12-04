/**
 * Rectangle selection math (B16.5). Pure: positions, a column-major 4×4 matrix
 * (projection · view · world) and a rectangle in normalized device coordinates.
 * Points behind the camera never count. Selection goes through occluders (like
 * Blender's X-ray): what the rectangle encloses is selected, visible or not.
 */
import { edges, parseEdge, type EditMesh, type SelectMode } from '../edit/edit-mesh'

export type Mat4 = ArrayLike<number>
/** [minX, minY, maxX, maxY] in NDC (-1…1, y up). */
export type NdcRect = readonly [number, number, number, number]

/** NDC rectangle from two client-space corners of an element of size w×h. */
export function rectFromClient(x0: number, y0: number, x1: number, y1: number, w: number, h: number): NdcRect {
  const nx = (x: number) => (x / w) * 2 - 1
  const ny = (y: number) => -((y / h) * 2 - 1)
  return [Math.min(nx(x0), nx(x1)), Math.min(ny(y0), ny(y1)), Math.max(nx(x0), nx(x1)), Math.max(ny(y0), ny(y1))]
}

export function pointInRect(m: Mat4, x: number, y: number, z: number, r: NdcRect): boolean {
  const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!
  if (w <= 1e-9) return false
  const px = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w
  const py = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w
  return px >= r[0] && px <= r[2] && py >= r[1] && py <= r[3]
}

/** True when any vertex lies in the rectangle. Large meshes are sampled (at most `maxSamples` vertices). */
export function anyPointInRect(positions: ArrayLike<number>, m: Mat4, r: NdcRect, maxSamples = 50_000): boolean {
  const count = Math.floor(positions.length / 3)
  const stride = Math.max(1, Math.ceil(count / maxSamples))
  for (let i = 0; i < count; i += stride) {
    if (pointInRect(m, positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!, r)) return true
  }
  return false
}

/**
 * Elements of an edit mesh inside the rectangle (`m` must include the object's world matrix):
 * vertices inside; edges with both ends inside; faces whose center is inside.
 */
export function elementsInRect(mesh: EditMesh, mode: SelectMode, m: Mat4, r: NdcRect): (number | string)[] {
  const p = mesh.positions
  const n = p.length / 3
  const inside = new Uint8Array(n)
  for (let i = 0; i < n; i++) inside[i] = pointInRect(m, p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, r) ? 1 : 0
  if (mode === 'vertex') {
    const out: number[] = []
    for (let i = 0; i < n; i++) if (inside[i]) out.push(i)
    return out
  }
  if (mode === 'edge') {
    return edges(mesh).filter((k) => {
      const [a, b] = parseEdge(k)
      return inside[a] === 1 && inside[b] === 1
    })
  }
  const out: number[] = []
  mesh.faces.forEach((loop, f) => {
    let x = 0
    let y = 0
    let z = 0
    for (const v of loop) {
      x += p[v * 3]!
      y += p[v * 3 + 1]!
      z += p[v * 3 + 2]!
    }
    const k = loop.length || 1
    if (pointInRect(m, x / k, y / k, z / k, r)) out.push(f)
  })
  return out
}
