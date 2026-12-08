import { describe, expect, it } from 'vitest'
import { addPrimitive, countPieces, joinMeshNodes, separateMeshNode, setTransform } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import type { MeshNode, Scene } from '@/core/project/types'

/** Two cubes 3 m apart joined into one object, like a generated pair of shoes. */
function pair(): { scene: Scene; id: string } {
  let scene = addPrimitive('cube', 'Zapatos').apply(createProject().scene)
  scene = addPrimitive('cube', 'B').apply(scene)
  const [a, b] = scene.rootIds as [string, string]
  scene = setTransform(b, { position: [3, 0, 0] }).apply(scene)
  return { scene: joinMeshNodes(a, [a, b]).apply(scene), id: a }
}

describe('separateMeshNode', () => {
  it('makes one object per piece, sharing material and transform', () => {
    const { scene, id } = pair()
    expect(countPieces(scene, id)).toBe(2)
    const next = separateMeshNode(id, {}, ['second']).apply(scene)
    expect(next.rootIds).toEqual([id, 'second'])
    const first = next.nodes[id] as MeshNode
    const second = next.nodes.second as MeshNode
    expect(second.materialId).toBe(first.materialId)
    // Each piece pivots on its own centre: the cubes were at x = 0 and x = 3.
    expect([first.transform.position[0], second.transform.position[0]].sort()).toEqual([0, 3])
    for (const n of [first, second]) {
      const xs = Array.from(next.meshes[n.meshId]!.positions).filter((_, i) => i % 3 === 0)
      expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0)
    }
    expect(second.name).not.toBe(first.name)
    expect(second.name.startsWith('Zapatos')).toBe(true)
    const total = (scene.meshes[(scene.nodes[id] as MeshNode).meshId]!.indices.length)
    expect(next.meshes[first.meshId]!.indices.length + next.meshes[second.meshId]!.indices.length).toBe(total)
    expect(next.meshes[(scene.nodes[id] as MeshNode).meshId]).toBeUndefined() // the joined mesh is collected
  })

  it('leaves a single piece untouched', () => {
    const scene = addPrimitive('cube', 'A').apply(createProject().scene)
    const id = scene.rootIds[0]!
    expect(countPieces(scene, id)).toBe(1)
    expect(separateMeshNode(id).apply(scene)).toBe(scene)
  })
})
