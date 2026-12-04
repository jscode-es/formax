/**
 * Polygon groups for sculpting (B9.4): one group id per triangle, made automatically from the
 * mesh — by creases (neighbouring faces whose normals differ more than an angle start a new
 * group) or by connected parts. The brush can be limited to the group under the stroke and the
 * mask can protect everything outside a group.
 */
import type { SculptMesh } from './sculpt-mesh'

export interface Polygroups {
  /** Group id per triangle (0 … count-1). */
  ids: Uint32Array
  count: number
}

type GroupMesh = Pick<SculptMesh, 'positions' | 'indices' | 'triangleCount' | 'vtOffsets' | 'vtList'>

function faceNormals(m: GroupMesh): Float32Array {
  const { positions: p, indices: t } = m
  const out = new Float32Array(m.triangleCount * 3)
  for (let f = 0; f < m.triangleCount; f++) {
    const a = t[f * 3]! * 3
    const b = t[f * 3 + 1]! * 3
    const c = t[f * 3 + 2]! * 3
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len
    ny /= len
    nz /= len
    out[f * 3] = nx
    out[f * 3 + 1] = ny
    out[f * 3 + 2] = nz
  }
  return out
}

/** Triangle across edge (a, b) from `f`, or -1 (open edge). Non-manifold edges take the first. */
function across(m: GroupMesh, f: number, a: number, b: number): number {
  for (let k = m.vtOffsets[a]!; k < m.vtOffsets[a + 1]!; k++) {
    const g = m.vtList[k]!
    if (g === f) continue
    const t0 = m.indices[g * 3]!, t1 = m.indices[g * 3 + 1]!, t2 = m.indices[g * 3 + 2]!
    if (t0 === b || t1 === b || t2 === b) return g
  }
  return -1
}

/** Flood fill over shared edges; `joins(f, g)` decides whether g belongs with f. */
function flood(m: GroupMesh, joins: (f: number, g: number) => boolean): Polygroups {
  const ids = new Uint32Array(m.triangleCount).fill(0xffffffff)
  const stack: number[] = []
  let count = 0
  for (let seed = 0; seed < m.triangleCount; seed++) {
    if (ids[seed] !== 0xffffffff) continue
    ids[seed] = count
    stack.push(seed)
    while (stack.length) {
      const f = stack.pop()!
      const v0 = m.indices[f * 3]!, v1 = m.indices[f * 3 + 1]!, v2 = m.indices[f * 3 + 2]!
      for (const [a, b] of [[v0, v1], [v1, v2], [v2, v0]] as const) {
        const g = across(m, f, a, b)
        if (g < 0 || ids[g] !== 0xffffffff || !joins(f, g)) continue
        ids[g] = count
        stack.push(g)
      }
    }
    count++
  }
  return { ids, count }
}

/** Groups split where neighbouring faces bend more than `angleDeg` (hard edges, creases). */
export function polygroupsByAngle(m: GroupMesh, angleDeg = 30): Polygroups {
  const n = faceNormals(m)
  const cos = Math.cos((Math.min(179, Math.max(1, angleDeg)) * Math.PI) / 180)
  return flood(m, (f, g) => n[f * 3]! * n[g * 3]! + n[f * 3 + 1]! * n[g * 3 + 1]! + n[f * 3 + 2]! * n[g * 3 + 2]! >= cos)
}

/** One group per connected part. */
export function polygroupsByParts(m: GroupMesh): Polygroups {
  return flood(m, () => true)
}

/** 1 for each vertex that touches a triangle of `group`, else 0. */
export function verticesOfGroup(m: Pick<SculptMesh, 'indices' | 'vertexCount'>, groups: Polygroups, group: number, out: Uint8Array = new Uint8Array(m.vertexCount)): Uint8Array {
  out.fill(0)
  for (let f = 0; f < groups.ids.length; f++) {
    if (groups.ids[f] !== group) continue
    out[m.indices[f * 3]!] = 1
    out[m.indices[f * 3 + 1]!] = 1
    out[m.indices[f * 3 + 2]!] = 1
  }
  return out
}

/** A stable, well-spread colour per group (golden-ratio hues), linear RGB. */
export function polygroupColor(group: number): [number, number, number] {
  const h = (group * 0.618033988749895) % 1
  const s = 0.45
  const l = 0.62
  const k = (n: number) => (n + h * 12) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return [lin(f(0)), lin(f(8)), lin(f(4))]
}
