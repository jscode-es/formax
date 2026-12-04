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
}

function localOf(scene: Scene, pose: PoseMap, id: string): TRS {
  const t = scene.nodes[id]!.transform
  const p = pose.get(id)
  return { position: [...(p?.position ?? t.position)] as V3, rotation: [...(p?.rotation ?? t.rotation)] as V3, scale: [...(p?.scale ?? t.scale)] as V3 }
}

function worldOf(scene: Scene, pose: PoseMap, id: string | null): Mat4 {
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
export function ikDragRotations(scene: Scene, pose: PoseMap, id: string, transform: Transform, dragId: string, length: number, state: IkDragState | null): { chain: string[]; rotations: V3[]; state: IkDragState } | null {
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
  const s = state && state.dragId === dragId && state.id === id ? state : { id, dragId, start: apply(local), local }
  // The gizmo moves the bone in its parent's frame; that frame turns as the chain solves, so the
  // drag offset is taken in the current frame and added to where the joint started.
  const o = [transform.position[0] - s.local[0], transform.position[1] - s.local[1], transform.position[2] - s.local[2]]
  const target: V3 = [
    s.start[0] + parent[0]! * o[0]! + parent[4]! * o[1]! + parent[8]! * o[2]!,
    s.start[1] + parent[1]! * o[0]! + parent[5]! * o[1]! + parent[9]! * o[2]!,
    s.start[2] + parent[2]! * o[0]! + parent[6]! * o[1]! + parent[10]! * o[2]!,
  ]
  const root = scene.nodes[chain[0]!]!.parentId
  const { rotations } = solveIk(worldOf(scene, pose, root), chain.map((c) => localOf(scene, pose, c)), s.local, target)
  return { chain, rotations, state: s }
}
