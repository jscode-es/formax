import { describe, expect, it } from 'vitest'
import { addPrimitive, importContent, sceneToContent } from '@/core/commands/scene-commands'
import { createGroupNode, createProject } from '@/core/project/factory'
import { addNode, extractSubscene, reparent } from '@/core/project/scene-ops'

describe('extractSubscene / sceneToContent', () => {
  it('extracts selected subtrees with only their meshes and materials', () => {
    const a = addPrimitive('cube', 'A')
    const b = addPrimitive('sphere', 'B')
    const group = createGroupNode('G')
    let scene = b.apply(a.apply(createProject().scene))
    scene = addNode(scene, group)
    scene = reparent(scene, a.selectAfter![0]!, group.id)

    const sub = extractSubscene(scene, [group.id])
    expect(sub.rootIds).toEqual([group.id])
    expect(Object.keys(sub.nodes)).toHaveLength(2)
    expect(Object.keys(sub.meshes)).toHaveLength(1)
    expect(Object.keys(sub.materials)).toHaveLength(1)
  })

  it('selected child of a selected parent is not a separate root', () => {
    const a = addPrimitive('cube', 'A')
    const group = createGroupNode('G')
    let scene = addNode(a.apply(createProject().scene), group)
    scene = reparent(scene, a.selectAfter![0]!, group.id)
    expect(extractSubscene(scene, [group.id, a.selectAfter![0]!]).rootIds).toEqual([group.id])
  })

  it('can insert the same content twice without id collisions', () => {
    const source = addPrimitive('cube', 'Cubo').apply(createProject().scene)
    let target = createProject().scene
    target = importContent(sceneToContent(source), 'x').apply(target)
    target = importContent(sceneToContent(source), 'x').apply(target)
    expect(Object.keys(target.nodes)).toHaveLength(2)
    expect(Object.keys(target.meshes)).toHaveLength(2)
    expect(Object.values(target.nodes).map((n) => n.name).sort()).toEqual(['Cubo', 'Cubo.001'])
  })
})
