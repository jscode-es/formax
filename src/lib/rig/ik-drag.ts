/**
 * The math of an IK drag (B11.3), separate from the stores so it can be tested on its own: from
 * a gizmo position of a bone, the rotations of its parent chain that bring the bone's joint
 * there. `pose` overrides document transforms (animation), like the viewport shows them.
 */
import type { Scene, Transform } from '@/core/project/types'
import { composeTRS, multiply, type Mat4, type TRS } from '@/geometry/mesh/transform'
import { solveIk } from '@/geometry/rig/ik'
import type { V3 } from '@/geometry/rig/rig'

export type PoseMap = ReadonlyMap<string, Partial<Record<'position' | 'rotation' | 'scale', [number, number, number]>>>

/** Where the joint was when the drag started, and the bone's local position then. */
export interface IkDragState {
  id: string
  dragId: string
  start: V3
  local: V3
  /** Pole kept from the drag start (the way the chain was bent), when the chain has a joint. */
  pole?: V3
}

/** Options of an IK drag (Rigging › IK). */
export interface IkDragOptions {
  /** Keep the bend direction the chain had when the drag started (a pole from the start pose). */
  keepBend?: boolean
  /** Each joint may turn at most this many radians from its rest pose on each axis (0 = free). */
  maxAngle?: number
}

export function localOf(scene: Scene, pose: PoseMap, id: string): TRS {
  const t = scene.nodes[id]!.transform
  const p = pose.get(id)
  return { position: [...(p?.position ?? t.position)] as V3, rotation: [...(p?.rotation ?? t.rotation)] as V3, scale: [...(p?.scale ?? t.scale)] as V3 }
}

export function worldOf(scene: Scene, pose: PoseMap, id: string | null): Mat4 {
  const ids: string[] = []
  for (let cur = id; cur; cur = scene.nodes[cur]?.parentId ?? null) ids.unshift(cur)
  let m = composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
  for (const n of ids) m = multiply(m, composeTRS(localOf(scene, pose, n)))
  return m
}

/** Up to `length` parent bones of `id`, root first. */
export function ikChain(scene: Scene, id: string, length: number): string[] {
  const chain: string[] = []
  for (let cur = scene.nodes[id]?.parentId ?? null; cur && chain.length < length && scene.nodes[cur]?.kind === 'bone'; cur = scene.nodes[cur]!.parentId) chain.unshift(cur)
  return chain
}

/**
 * Rotations for the chain of bone `id` so its joint follows the gizmo (`transform.position`, in
 * the bone's parent frame). `state` carries the drag start between events (pass the returned one).
 */
export function ikDragRotations(
  scene: Scene,
  pose: PoseMap,
  id: string,
  transform: Transform,
  dragId: string,
  length: number,
  state: IkDragState | null,
  options: IkDragOptions = {},
): { chain: string[]; rotations: V3[]; state: IkDragState } | null {
  const chain = ikChain(scene, id, length)
  if (!chain.length) return null
  const last = chain[chain.length - 1]!
  const parent = worldOf(scene, pose, last)
  const apply = (p: readonly number[]): V3 => [
    parent[0]! * p[0]! + parent[4]! * p[1]! + parent[8]! * p[2]! + parent[12]!,
    parent[1]! * p[0]! + parent[5]! * p[1]! + parent[9]! * p[2]! + parent[13]!,
    parent[2]! * p[0]! + parent[6]! * p[1]! + parent[10]! * p[2]! + parent[14]!,
  ]
  const local = localOf(scene, pose, id).position as V3
  const s: IkDragState = state && state.dragId === dragId && state.id === id ? state : { id, dragId, start: apply(local), local, ...poleAtStart(scene, pose, chain, apply(local), options) }
  // The gizmo moves the bone in its parent's frame; that frame turns as the chain solves, so the
  // drag offset is taken in the current frame and added to where the joint started.
  const o = [transform.position[0] - s.local[0], transform.position[1] - s.local[1], transform.position[2] - s.local[2]]
  const target: V3 = [
    s.start[0] + parent[0]! * o[0]! + parent[4]! * o[1]! + parent[8]! * o[2]!,
    s.start[1] + parent[1]! * o[0]! + parent[5]! * o[1]! + parent[9]! * o[2]!,
    s.start[2] + parent[2]! * o[0]! + parent[6]! * o[1]! + parent[10]! * o[2]!,
  ]
  const root = scene.nodes[chain[0]!]!.parentId
  const max = options.maxAngle ?? 0
  const limits = max > 0
    ? chain.map((c) => {
        const node = scene.nodes[c]!
        const rest = (node.kind === 'bone' && node.rest?.rotation) || node.transform.rotation
        return { min: rest.map((v) => v - max) as V3, max: rest.map((v) => v + max) as V3 }
      })
    : undefined
  const { rotations } = solveIk(worldOf(scene, pose, root), chain.map((c) => localOf(scene, pose, c)), s.local, target, { ...(s.pole ? { pole: s.pole } : {}), ...(limits ? { limits } : {}) })
  return { chain, rotations, state: s }
}

/** The pole that keeps the chain bent the way it is now: past the middle joint, away from the root→end line. */
export function poleAtStart(scene: Scene, pose: PoseMap, chain: readonly string[], end: V3, options: IkDragOptions): { pole?: V3 } {
  if (!options.keepBend || chain.length < 2) return {}
  const head = (id: string): V3 => {
    const m = worldOf(scene, pose, id)
    return [m[12]!, m[13]!, m[14]!]
  }
  const root = head(chain[0]!)
  const mid = head(chain[1]!)
  const re: V3 = [end[0] - root[0], end[1] - root[1], end[2] - root[2]]
  const reLen = Math.hypot(...re)
  if (reLen < 1e-9) return {}
  const t = ((mid[0] - root[0]) * re[0] + (mid[1] - root[1]) * re[1] + (mid[2] - root[2]) * re[2]) / (reLen * reLen)
  const bend: V3 = [mid[0] - (root[0] + re[0] * t), mid[1] - (root[1] + re[1] * t), mid[2] - (root[2] + re[2] * t)]
  const bl = Math.hypot(...bend)
  // A straight chain has no bend to keep yet.
  if (bl < reLen * 1e-3) return {}
  return { pole: [mid[0] + (bend[0] / bl) * reLen, mid[1] + (bend[1] / bl) * reLen, mid[2] + (bend[2] / bl) * reLen] }
}
