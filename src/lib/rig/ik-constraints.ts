/**
 * Persistent IK targets (B11.3), evaluated on top of the animation pose: every bone with `ik`
 * has its joint pulled to its target node's world position by turning its parent chain. The
 * chain bends the way it does in the rest pose (a pole from the rest pose), so it does not flip.
 * Pure: the result is a new pose map; the document keeps the bones' own transforms until
 * "Apply IK" writes the solved rotations.
 */
import type { Scene, Transform } from '@/core/project/types'
import { solveIk } from '@/geometry/rig/ik'
import type { V3 } from '@/geometry/rig/rig'
import { ikChain, localOf, poleAtStart, worldOf, type PoseMap } from './ik-drag'

type PoseEntry = Partial<Record<'position' | 'rotation' | 'scale', [number, number, number]>>

/** Bones with an IK target whose target still exists, parents first. */
export function ikConstrainedBones(scene: Scene): string[] {
  const depth = (id: string) => {
    let d = 0
    for (let cur = scene.nodes[id]?.parentId ?? null; cur; cur = scene.nodes[cur]?.parentId ?? null) d++
    return d
  }
  return Object.values(scene.nodes)
    .filter((n) => n.kind === 'bone' && n.ik && scene.nodes[n.ik.targetId] && n.ik.targetId !== n.id)
    .map((n) => n.id)
    .sort((a, b) => depth(a) - depth(b))
}

export function hasIkTargets(scene: Scene): boolean {
  return Object.values(scene.nodes).some((n) => n.kind === 'bone' && !!n.ik)
}

/** The pose with every IK chain solved (input untouched). */
export function applyIkTargets(scene: Scene, pose: PoseMap): Map<string, PoseEntry> {
  const out = new Map<string, PoseEntry>(pose as Map<string, PoseEntry>)
  for (const id of ikConstrainedBones(scene)) {
    const bone = scene.nodes[id]!
    if (bone.kind !== 'bone' || !bone.ik) continue
    const chain = ikChain(scene, id, bone.ik.chain)
    if (!chain.length || chain.includes(bone.ik.targetId)) continue
    const tw = worldOf(scene, out, bone.ik.targetId)
    const target: V3 = [tw[12]!, tw[13]!, tw[14]!]
    const root = scene.nodes[chain[0]!]!.parentId
    const local = localOf(scene, out, id).position as V3
    const { rotations } = solveIk(worldOf(scene, out, root), chain.map((c) => localOf(scene, out, c)), local, target, poleFromRest(scene, out, chain, id))
    chain.forEach((c, i) => out.set(c, { ...(out.get(c) ?? {}), rotation: rotations[i]! }))
  }
  return out
}

/** Pole from the chain's rest pose (the bend it was built with), in the current frame. */
function poleFromRest(scene: Scene, pose: PoseMap, chain: readonly string[], end: string): { pole?: V3 } {
  if (chain.length < 2) return {}
  const rest = new Map<string, PoseEntry>(pose as Map<string, PoseEntry>)
  for (const id of [...chain, end]) {
    const n = scene.nodes[id]
    const r: Transform | undefined = n?.kind === 'bone' ? n.rest : undefined
    if (r) rest.set(id, { ...(rest.get(id) ?? {}), rotation: [...r.rotation] as V3, position: [...r.position] as V3 })
  }
  const m = worldOf(scene, rest, end)
  return poleAtStart(scene, rest, chain, [m[12]!, m[13]!, m[14]!], { keepBend: true })
}
