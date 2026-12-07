/**
 * Rest on the grid (the y = 0 floor): where each object must go so its lowest point touches the
 * ground. Pure: reads the document (rest pose of skinned meshes, no animation pose).
 */
import { invert, transformPositions } from '@/geometry/mesh/transform'
import { descendants } from './scene-ops'
import type { Scene, Vec3 } from './types'
import { worldMatrix } from './world'

/** Lowest world y of the meshes and point clouds of a node and its children (null = no geometry). */
export function lowestY(scene: Scene, id: string): number | null {
  let low = Infinity
  for (const n of [id, ...descendants(scene, id)]) {
    const node = scene.nodes[n]
    const positions = node?.kind === 'mesh' ? scene.meshes[node.meshId]?.positions : node?.kind === 'points' ? scene.pointClouds[node.pointsId]?.positions : undefined
    if (!positions?.length || node?.visible === false) continue
    const world = transformPositions(positions, worldMatrix(scene, n))
    for (let i = 1; i < world.length; i += 3) if (world[i]! < low) low = world[i]!
  }
  return Number.isFinite(low) ? low : null
}

/**
 * New local positions for `ids` (only the top ones: a child moves with its selected parent) so
 * each rests on the ground on its own. Objects without geometry and those already there are left out.
 */
export function groundPositions(scene: Scene, ids: readonly string[]): { id: string; position: Vec3 }[] {
  const set = new Set(ids)
  const top = ids.filter((id) => {
    for (let p = scene.nodes[id]?.parentId ?? null; p; p = scene.nodes[p]?.parentId ?? null) if (set.has(p)) return false
    return !!scene.nodes[id]
  })
  const out: { id: string; position: Vec3 }[] = []
  for (const id of top) {
    const low = lowestY(scene, id)
    if (low === null || Math.abs(low) < 1e-7) continue
    const w = worldMatrix(scene, id)
    const target = [w[12]!, w[13]! - low, w[14]!]
    const parent = scene.nodes[id]!.parentId
    const toParent = parent ? invert(worldMatrix(scene, parent)) : null
    const m = toParent
    const position: Vec3 = m
      ? [
          m[0]! * target[0]! + m[4]! * target[1]! + m[8]! * target[2]! + m[12]!,
          m[1]! * target[0]! + m[5]! * target[1]! + m[9]! * target[2]! + m[13]!,
          m[2]! * target[0]! + m[6]! * target[1]! + m[10]! * target[2]! + m[14]!,
        ]
      : [target[0]!, target[1]!, target[2]!]
    out.push({ id, position })
  }
  return out
}
