/**
 * Automatic skin weights (B11.3), pure TS. Each vertex is weighted by its distance to every bone
 * segment (inverse square-of-square falloff, so the nearest bones dominate; bones much farther
 * than the nearest get nothing), optionally smoothed
 * over the mesh, then reduced to the 4 strongest influences (the glTF / GPU limit) summing to 1.
 * Vertices at the same position (UV seams) share weights, so seams never tear when posed.
 * Bones with a side (.L / .R) only share a vertex with bones of the same side or of the middle.
 */
import type { V3 } from './rig'

export interface WeightOptions {
  /** Laplacian smoothing passes over the welded mesh (0 = none). */
  smoothPasses?: number
}

const MAX_INFLUENCES = 4
/**
 * Bones farther than this multiple of the nearest bone's distance get no weight: with a pure
 * inverse-distance falloff a small bone (toes, a finger) still pulls ~10% of distant vertices
 * (the heel), which shows as a drag when posed. Joints, where distances are similar, keep their
 * blend; smoothing then softens the cut.
 */
const REACH = 1.4

function segmentDistance2(p: V3, a: V3, b: V3): number {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2]
  const ll = abx * abx + aby * aby + abz * abz
  const t = ll > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / ll)) : 0
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t
  return dx * dx + dy * dy + dz * dz
}

/** Welded vertex id per vertex (same position within 1e-6 → same id). */
export function weld(positions: Float32Array): { map: Uint32Array; count: number } {
  const n = positions.length / 3
  const map = new Uint32Array(n)
  const seen = new Map<string, number>()
  let count = 0
  const q = (v: number) => Math.round(v * 1e6)
  for (let i = 0; i < n; i++) {
    const key = `${q(positions[i * 3]!)},${q(positions[i * 3 + 1]!)},${q(positions[i * 3 + 2]!)}`
    let id = seen.get(key)
    if (id === undefined) {
      id = count++
      seen.set(key, id)
    }
    map[i] = id
  }
  return { map, count }
}

/**
 * `positions` and `bones` in the same space (world). Returns 4 joint indices and 4 weights per
 * vertex; bones are indexed by their position in `bones`.
 */
export function computeSkinWeights(
  positions: Float32Array,
  indices: Uint32Array,
  bones: readonly { head: V3; tail: V3; side?: 'L' | 'R' }[],
  opts: WeightOptions = {},
): { joints: Uint32Array; weights: Float32Array } {
  const nb = bones.length
  const { map, count } = weld(positions)
  // Representative position of each welded vertex.
  const rep = new Float32Array(count * 3)
  for (let i = 0; i < map.length; i++) rep.set(positions.subarray(i * 3, i * 3 + 3), map[i]! * 3)
  const avgLen = nb ? bones.reduce((s, b) => s + Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]), 0) / nb : 1
  const eps = (0.05 * avgLen) ** 2 + 1e-12
  // Dense per-welded-vertex weights (count × bones).
  let dense = new Float32Array(count * nb)
  const vertexSide: ('L' | 'R' | undefined)[] = new Array(count)
  for (let v = 0; v < count; v++) {
    const p: V3 = [rep[v * 3]!, rep[v * 3 + 1]!, rep[v * 3 + 2]!]
    let nearest = Infinity
    let nearestBone = -1
    for (let b = 0; b < nb; b++) {
      const d2 = segmentDistance2(p, bones[b]!.head, bones[b]!.tail)
      dense[v * nb + b] = d2
      if (d2 < nearest) {
        nearest = d2
        nearestBone = b
      }
    }
    const limit = (nearest + eps) * REACH * REACH
    // A vertex of one limb never takes weight from the opposite one: with the legs (or an arm and
    // the thigh) close together, the inner faces would stretch between both sides once posed.
    const side = nearestBone >= 0 ? bones[nearestBone]!.side : undefined
    vertexSide[v] = side
    let sum = 0
    for (let b = 0; b < nb; b++) {
      const d2 = dense[v * nb + b]!
      const other = side !== undefined && bones[b]!.side !== undefined && bones[b]!.side !== side
      const w = other || d2 + eps > limit ? 0 : 1 / ((d2 + eps) * (d2 + eps))
      dense[v * nb + b] = w
      sum += w
    }
    for (let b = 0; b < nb; b++) dense[v * nb + b]! /= sum || 1
  }
  // Smoothing over welded edges.
  const passes = Math.max(0, Math.floor(opts.smoothPasses ?? 0))
  if (passes && nb) {
    const nbrs: Set<number>[] = Array.from({ length: count }, () => new Set())
    for (let t = 0; t < indices.length; t += 3) {
      const a = map[indices[t]!]!, b = map[indices[t + 1]!]!, c = map[indices[t + 2]!]!
      nbrs[a]!.add(b).add(c)
      nbrs[b]!.add(a).add(c)
      nbrs[c]!.add(a).add(b)
    }
    for (let pass = 0; pass < passes; pass++) {
      const next = new Float32Array(dense.length)
      for (let v = 0; v < count; v++) {
        const ns = nbrs[v]!
        const k = 1 / (ns.size + 1)
        for (let b = 0; b < nb; b++) {
          let s = dense[v * nb + b]!
          for (const u of ns) s += dense[u * nb + b]!
          next[v * nb + b] = s * k
        }
      }
      dense = next
    }
  }
  // Smoothing can carry weight across faces that join both limbs: drop it again.
  if (passes && nb) {
    for (let v = 0; v < count; v++) {
      const side = vertexSide[v]
      if (side === undefined) continue
      for (let b = 0; b < nb; b++) if (bones[b]!.side !== undefined && bones[b]!.side !== side) dense[v * nb + b] = 0
    }
  }
  // Top 4 per welded vertex, normalized, copied to every vertex.
  const joints = new Uint32Array(map.length * MAX_INFLUENCES)
  const weights = new Float32Array(map.length * MAX_INFLUENCES)
  const topJ = new Uint32Array(MAX_INFLUENCES)
  const topW = new Float32Array(MAX_INFLUENCES)
  const wJ = new Uint32Array(count * MAX_INFLUENCES)
  const wW = new Float32Array(count * MAX_INFLUENCES)
  for (let v = 0; v < count; v++) {
    topJ.fill(0)
    topW.fill(0)
    for (let b = 0; b < nb; b++) {
      const w = dense[v * nb + b]!
      let k = MAX_INFLUENCES - 1
      if (w <= topW[k]!) continue
      while (k > 0 && topW[k - 1]! < w) {
        topW[k] = topW[k - 1]!
        topJ[k] = topJ[k - 1]!
        k--
      }
      topW[k] = w
      topJ[k] = b
    }
    let s = 0
    for (let k = 0; k < MAX_INFLUENCES; k++) s += topW[k]!
    for (let k = 0; k < MAX_INFLUENCES; k++) {
      wJ[v * MAX_INFLUENCES + k] = topJ[k]!
      wW[v * MAX_INFLUENCES + k] = s > 0 ? topW[k]! / s : k === 0 ? 1 : 0
    }
  }
  for (let i = 0; i < map.length; i++) {
    joints.set(wJ.subarray(map[i]! * MAX_INFLUENCES, map[i]! * MAX_INFLUENCES + MAX_INFLUENCES), i * MAX_INFLUENCES)
    weights.set(wW.subarray(map[i]! * MAX_INFLUENCES, map[i]! * MAX_INFLUENCES + MAX_INFLUENCES), i * MAX_INFLUENCES)
  }
  return { joints, weights }
}
