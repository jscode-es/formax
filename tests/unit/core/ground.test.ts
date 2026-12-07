import { describe, expect, it } from 'vitest'
import { addPrimitive, setTransforms } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { groundPositions, lowestY } from '@/core/project/ground'
import type { Scene } from '@/core/project/types'

describe('rest on the grid', () => {
  it('moves an object so its lowest point is at y = 0, accounting for rotation and scale', () => {
    let scene = addPrimitive('cube', 'Cube').apply(createProject().scene) as Scene
    const id = scene.rootIds[0]!
    scene = setTransforms([{ id, transform: { position: [2, 3, -1], scale: [1, 2, 1], rotation: [0, 0, Math.PI / 4] } }]).apply(scene) as Scene
    const [move] = groundPositions(scene, [id])
    expect(move!.position[0]).toBeCloseTo(2)
    expect(move!.position[2]).toBeCloseTo(-1)
    const moved = setTransforms([{ id, transform: { position: move!.position } }]).apply(scene) as Scene
    expect(lowestY(moved, id)).toBeCloseTo(0, 6)
    expect(groundPositions(moved, [id])).toHaveLength(0)
  })

  it('moves a child in its parent space and skips children of selected parents', () => {
    let scene = addPrimitive('cube', 'A').apply(createProject().scene) as Scene
    scene = addPrimitive('cube', 'B').apply(scene) as Scene
    const [a, b] = scene.rootIds as [string, string]
    // Parent B under a scaled, raised A.
    scene = { ...scene, rootIds: [a], nodes: { ...scene.nodes, [a]: { ...scene.nodes[a]!, children: [b], transform: { position: [0, 5, 0], rotation: [0, 0, 0], scale: [2, 2, 2] } }, [b]: { ...scene.nodes[b]!, parentId: a } } }
    expect(groundPositions(scene, [a, b]).map((m) => m.id)).toEqual([a])
    const [mb] = groundPositions(scene, [b])
    const moved = setTransforms([{ id: b, transform: { position: mb!.position } }]).apply(scene) as Scene
    expect(lowestY(moved, b)).toBeCloseTo(0, 6)
  })
})
