import { describe, expect, it } from 'vitest'
import { addGroup, addPrimitive } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { meshTargets, primaryMesh } from '@/core/project/scene-ops'

describe('mesh targets', () => {
  it('a group stands for the meshes inside it; the main one is the largest', () => {
    const cube = addPrimitive('cube', 'Cube')
    const sphere = addPrimitive('sphere', 'Sphere')
    let scene = sphere.apply(cube.apply(createProject().scene))
    const [cubeId, sphereId] = [cube.selectAfter![0]!, sphere.selectAfter![0]!]
    const group = addGroup('Model', [cubeId, sphereId])
    scene = group.apply(scene)
    const groupId = group.selectAfter![0]!

    expect(meshTargets(scene, [groupId])).toEqual([cubeId, sphereId])
    expect(meshTargets(scene, [cubeId, groupId])).toEqual([cubeId, sphereId])
    expect(primaryMesh(scene, groupId)).toBe(sphereId)
    expect(primaryMesh(scene, cubeId)).toBe(cubeId)
    expect(primaryMesh(scene, null)).toBeNull()
  })
})
