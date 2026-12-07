import { describe, expect, it } from 'vitest'
import { addPrimitive, joinMeshNodes, setTransform } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import type { MeshNode, Scene } from '@/core/project/types'

function twoCubes(): { scene: Scene; a: string; b: string } {
  let scene = addPrimitive('cube', 'A').apply(createProject().scene)
  scene = addPrimitive('cube', 'B').apply(scene)
  const [a, b] = scene.rootIds as [string, string]
  scene = setTransform(b, { position: [3, 0, 0] }).apply(scene)
  return { scene, a, b }
}

describe('joinMeshNodes', () => {
  it('merges the others into the active mesh, in its local space, as one object', () => {
    const { scene, a, b } = twoCubes()
    const before = scene.meshes[(scene.nodes[a] as MeshNode).meshId]!
    const next = joinMeshNodes(a, [a, b]).apply(scene)
    expect(next.rootIds).toEqual([a])
    expect(next.nodes[b]).toBeUndefined()
    const joined = next.meshes[(next.nodes[a] as MeshNode).meshId]!
    expect(joined.positions.length).toBe(before.positions.length * 2)
    // The second cube sits 3 m away on X in the active cube's space.
    let maxX = -Infinity
    for (let i = 0; i < joined.positions.length; i += 3) maxX = Math.max(maxX, joined.positions[i]!)
    expect(maxX).toBeCloseTo(3.5)
  })

  it('does nothing with a single mesh', () => {
    const { scene, a } = twoCubes()
    expect(joinMeshNodes(a, [a]).apply(scene)).toBe(scene)
  })
})
