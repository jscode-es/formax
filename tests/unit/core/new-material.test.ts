import { describe, expect, it } from 'vitest'
import { addPrimitive, assignNewMaterials, duplicateNodes } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'

describe('assignNewMaterials', () => {
  it('gives each mesh its own material, drops the unused one and redoes the same ids', () => {
    const add = addPrimitive('cube', 'Cubo')
    let scene = add.apply(createProject().scene)
    const cubeId = add.selectAfter![0]!
    const dup = duplicateNodes(scene, [cubeId])
    scene = dup.apply(scene)
    const copyId = dup.selectAfter![0]!
    const mat = (s: typeof scene, id: string) => (s.nodes[id] as { materialId: string }).materialId
    expect(mat(scene, copyId)).toBe(mat(scene, cubeId)) // duplicates share the material

    const cmd = assignNewMaterials([cubeId, copyId], (name) => `${name} mat`)
    const next = cmd.apply(scene)
    expect(mat(next, cubeId)).not.toBe(mat(next, copyId))
    expect(next.materials[mat(next, cubeId)]!.name).toBe('Cubo mat')
    expect(next.materials[mat(scene, cubeId)]).toBeUndefined() // no node uses the old one
    expect(mat(cmd.apply(scene), cubeId)).toBe(mat(next, cubeId))
  })
})
