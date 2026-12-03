/**
 * Automatic mesh repair (B10.5). Works on the position-welded topology but keeps the original
 * vertices (UV seams survive): removes degenerate/duplicate triangles and debris, makes winding
 * consistent and outward, and closes small holes with a fan around their centre.
 */
import { computeNormals, type MeshData } from '../mesh/mesh-data'
import { direction } from './analyze'
import { buildTopology } from './topology'

export interface RepairOptions {
  removeDegenerate?: boolean
  /** Remove pieces with less than this fraction of the triangles (0 = keep all). */
  smallComponentRatio?: number
  fixOrientation?: boolean
  fillHoles?: boolean
  /** Holes with more boundary edges than this are left open (big openings are usually intended). */
  maxHoleEdges?: number
}

export interface RepairReport {
  removedTriangles: number
  removedComponents: number
  flippedTriangles: number
  filledHoles: number
}

const DEFAULTS: Required<RepairOptions> = { removeDegenerate: true, smallComponentRatio: 0.01, fixOrientation: true, fillHoles: true, maxHoleEdges: 64 }

export function repairMesh(input: MeshData, options: RepairOptions = {}): { mesh: MeshData; report: RepairReport } {
  const o = { ...DEFAULTS, ...options }
  const report: RepairReport = { removedTriangles: 0, removedComponents: 0, flippedTriangles: 0, filledHoles: 0 }
  let positions = input.positions
  let uvs = input.uvs
  let tris = Array.from(input.indices)

  // 1. Degenerate and duplicate triangles.
  if (o.removeDegenerate) {
    const { weld } = buildTopology(input)
    const seen = new Set<string>()
    const kept: number[] = []
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t]!
      const b = tris[t + 1]!
      const c = tris[t + 2]!
      const wa = weld[a]!
      const wb = weld[b]!
      const wc = weld[c]!
      if (wa === wb || wb === wc || wa === wc || triArea(positions, a, b, c) < 1e-14) continue
      const key = [wa, wb, wc].sort((x, y) => x - y).join(',')
      if (seen.has(key)) continue
      seen.add(key)
      kept.push(a, b, c)
    }
    report.removedTriangles += (tris.length - kept.length) / 3
    tris = kept
  }

  // 2. Small disconnected pieces.
  if (o.smallComponentRatio > 0) {
    const mesh = { positions, indices: Uint32Array.from(tris) }
    const comp = components(mesh)
    if (comp.count > 1) {
      const limit = (tris.length / 3) * o.smallComponentRatio
      const kept: number[] = []
      const removed = new Set<number>()
      for (let t = 0; t < tris.length / 3; t++) {
        if (comp.size[comp.of[t]!]! < limit) {
          removed.add(comp.of[t]!)
          continue
        }
        kept.push(tris[t * 3]!, tris[t * 3 + 1]!, tris[t * 3 + 2]!)
      }
      // Never delete everything: when every piece is small, keep them.
      if (kept.length) {
        report.removedComponents = removed.size
        report.removedTriangles += (tris.length - kept.length) / 3
        tris = kept
      }
    }
  }

  // 3. Consistent, outward winding.
  if (o.fixOrientation && tris.length) {
    const idx = Uint32Array.from(tris)
    const topo = buildTopology({ positions, indices: idx })
    const w = topo.weld
    const count = idx.length / 3
    const flip = new Uint8Array(count)
    const visited = new Uint8Array(count)
    const comp = new Int32Array(count).fill(-1)
    // Triangle adjacency through manifold edges.
    const neighbours: number[][] = Array.from({ length: count }, () => [])
    for (const list of topo.edges.values()) {
      if (list.length === 2) {
        neighbours[list[0]!]!.push(list[1]!)
        neighbours[list[1]!]!.push(list[0]!)
      }
    }
    let c = 0
    for (let seed = 0; seed < count; seed++) {
      if (visited[seed]) continue
      visited[seed] = 1
      comp[seed] = c
      const queue = [seed]
      while (queue.length) {
        const t = queue.pop()!
        for (const n of neighbours[t]!) {
          if (visited[n]) continue
          // Shared edge must run opposite ways once both flips are applied.
          const [a, b] = sharedEdge(idx, w, t, n)
          const dt = direction(idx, w, t, a, b) * (flip[t] ? -1 : 1)
          const dn = direction(idx, w, n, a, b)
          flip[n] = dt === dn ? 1 : 0
          visited[n] = 1
          comp[n] = c
          queue.push(n)
        }
      }
      c++
    }
    // Inside-out pieces (negative volume) are flipped as a whole.
    const vol = new Float64Array(c)
    for (let t = 0; t < count; t++) vol[comp[t]!] = vol[comp[t]!]! + signedVolume(positions, idx[t * 3]!, idx[t * 3 + 1]!, idx[t * 3 + 2]!) * (flip[t] ? -1 : 1)
    for (let t = 0; t < count; t++) {
      if (vol[comp[t]!]! < 0) flip[t] = flip[t]! ^ 1
      if (flip[t]) {
        const b = tris[t * 3 + 1]!
        tris[t * 3 + 1] = tris[t * 3 + 2]!
        tris[t * 3 + 2] = b
        report.flippedTriangles++
      }
    }
  }

  // 4. Close small holes.
  if (o.fillHoles && tris.length) {
    const filled = fillHoles({ positions, uvs, indices: Uint32Array.from(tris) }, o.maxHoleEdges)
    positions = filled.positions
    uvs = filled.uvs
    tris = Array.from(filled.indices)
    report.filledHoles = filled.holes
  }

  const mesh = compact({ positions, indices: Uint32Array.from(tris), ...(uvs ? { uvs } : {}) })
  return { mesh: { ...mesh, normals: computeNormals(mesh) }, report }
}

function triArea(p: Float32Array, a: number, b: number, c: number): number {
  const ux = p[b * 3]! - p[a * 3]!
  const uy = p[b * 3 + 1]! - p[a * 3 + 1]!
  const uz = p[b * 3 + 2]! - p[a * 3 + 2]!
  const vx = p[c * 3]! - p[a * 3]!
  const vy = p[c * 3 + 1]! - p[a * 3 + 1]!
  const vz = p[c * 3 + 2]! - p[a * 3 + 2]!
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
}

function signedVolume(p: Float32Array, a: number, b: number, c: number): number {
  const [ax, ay, az] = [p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!]
  const [bx, by, bz] = [p[b * 3]!, p[b * 3 + 1]!, p[b * 3 + 2]!]
  const [cx, cy, cz] = [p[c * 3]!, p[c * 3 + 1]!, p[c * 3 + 2]!]
  return (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
}

function sharedEdge(idx: Uint32Array, w: Uint32Array, t: number, n: number): [number, number] {
  const a = [w[idx[t * 3]!]!, w[idx[t * 3 + 1]!]!, w[idx[t * 3 + 2]!]!]
  const b = new Set([w[idx[n * 3]!]!, w[idx[n * 3 + 1]!]!, w[idx[n * 3 + 2]!]!])
  const s = a.filter((v) => b.has(v))
  return [s[0]!, s[1]!]
}

/** Connected pieces by triangle (welded positions). */
function components(mesh: MeshData): { of: Int32Array; size: number[]; count: number } {
  const topo = buildTopology(mesh)
  const w = topo.weld
  const parent = new Int32Array(topo.weldedCount)
  for (let i = 0; i < parent.length; i++) parent[i] = i
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!
      x = parent[x]!
    }
    return x
  }
  const idx = mesh.indices
  for (let t = 0; t < idx.length / 3; t++) {
    const a = find(w[idx[t * 3]!]!)
    parent[find(w[idx[t * 3 + 1]!]!)] = a
    parent[find(w[idx[t * 3 + 2]!]!)] = a
  }
  const ids = new Map<number, number>()
  const of = new Int32Array(idx.length / 3)
  const size: number[] = []
  for (let t = 0; t < of.length; t++) {
    const r = find(w[idx[t * 3]!]!)
    let id = ids.get(r)
    if (id === undefined) {
      id = ids.size
      ids.set(r, id)
      size.push(0)
    }
    of[t] = id
    size[id]!++
  }
  return { of, size, count: size.length }
}

/** Boundary loops (open edges) with at most `maxEdges` edges get a fan of triangles. */
function fillHoles(mesh: MeshData, maxEdges: number): { positions: Float32Array; uvs?: Float32Array; indices: Uint32Array; holes: number } {
  const topo = buildTopology(mesh)
  const w = topo.weld
  const idx = mesh.indices
  // A representative source vertex per welded id.
  const rep = new Int32Array(topo.weldedCount).fill(-1)
  for (let i = 0; i < w.length; i++) if (rep[w[i]!] === -1) rep[w[i]!] = i
  // Directed boundary edges as they appear in their triangle: a → b. The hole runs b → a.
  const next = new Map<number, number>()
  const ambiguous = new Set<number>()
  for (const [key, list] of topo.edges) {
    if (list.length !== 1) continue
    const t = list[0]!
    const a0 = Math.floor(key / topo.weldedCount)
    const b0 = key % topo.weldedCount
    const [a, b] = direction(idx, w, t, a0, b0) === 1 ? [a0, b0] : [b0, a0]
    // Hole loop direction: b → a.
    if (next.has(b)) ambiguous.add(b)
    next.set(b, a)
  }
  const used = new Set<number>()
  const positions = Array.from(mesh.positions)
  const uvs = mesh.uvs ? Array.from(mesh.uvs) : null
  const tris = Array.from(idx)
  let holes = 0
  for (const start of next.keys()) {
    if (used.has(start)) continue
    const loop: number[] = []
    let v = start
    let ok = true
    while (true) {
      if (ambiguous.has(v) || loop.length > maxEdges) {
        ok = false
        break
      }
      loop.push(v)
      used.add(v)
      const n = next.get(v)
      if (n === undefined) {
        ok = false
        break
      }
      if (n === start) break
      if (used.has(n)) {
        ok = false
        break
      }
      v = n
    }
    if (!ok || loop.length < 3) continue
    holes++
    if (loop.length === 3) {
      tris.push(rep[loop[0]!]!, rep[loop[1]!]!, rep[loop[2]!]!)
      continue
    }
    // Fan around a new centre vertex.
    const c = positions.length / 3
    let x = 0
    let y = 0
    let z = 0
    let u = 0
    let vv = 0
    for (const l of loop) {
      const s = rep[l]!
      x += mesh.positions[s * 3]!
      y += mesh.positions[s * 3 + 1]!
      z += mesh.positions[s * 3 + 2]!
      if (mesh.uvs) {
        u += mesh.uvs[s * 2]!
        vv += mesh.uvs[s * 2 + 1]!
      }
    }
    positions.push(x / loop.length, y / loop.length, z / loop.length)
    if (uvs) uvs.push(u / loop.length, vv / loop.length)
    for (let i = 0; i < loop.length; i++) tris.push(rep[loop[i]!]!, rep[loop[(i + 1) % loop.length]!]!, c)
  }
  return { positions: Float32Array.from(positions), ...(uvs ? { uvs: Float32Array.from(uvs) } : {}), indices: Uint32Array.from(tris), holes }
}

/** Drops unreferenced vertices. */
function compact(mesh: MeshData): MeshData {
  const n = mesh.positions.length / 3
  const remap = new Int32Array(n).fill(-1)
  let count = 0
  const indices = new Uint32Array(mesh.indices.length)
  for (let i = 0; i < indices.length; i++) {
    const v = mesh.indices[i]!
    if (remap[v] === -1) remap[v] = count++
    indices[i] = remap[v]!
  }
  if (count === n) return { ...mesh, indices: mesh.indices }
  const positions = new Float32Array(count * 3)
  const uvs = mesh.uvs ? new Float32Array(count * 2) : undefined
  for (let v = 0; v < n; v++) {
    const r = remap[v]!
    if (r < 0) continue
    positions.set(mesh.positions.subarray(v * 3, v * 3 + 3), r * 3)
    if (uvs && mesh.uvs) uvs.set(mesh.uvs.subarray(v * 2, v * 2 + 2), r * 2)
  }
  return { positions, indices, ...(uvs ? { uvs } : {}) }
}

