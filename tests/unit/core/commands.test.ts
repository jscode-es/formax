import { describe, expect, it } from 'vitest'
import { addPrimitive, deleteNodes, duplicateNodes, moveNode, renameNode } from '@/core/commands/scene-commands'
import { createHistory, execute, redo, undo } from '@/core/history/history'
import { createGroupNode, createProject } from '@/core/project/factory'
import { addNode } from '@/core/project/scene-ops'

describe('scene commands', () => {
  it('adds a primitive with mesh + material and selects it', () => {
    const cmd = addPrimitive('sphere', 'Esfera')
    const scene = cmd.apply(createProject().scene)
    const node = scene.nodes[cmd.selectAfter![0]!]!
    expect(node.kind).toBe('mesh')
    expect(Object.keys(scene.meshes)).toHaveLength(1)
    expect(Object.keys(scene.materials)).toHaveLength(1)
    expect(node.name).toBe('Esfera')
  })

  it('redo recreates the same ids', () => {
    const cmd = addPrimitive('cube', 'Cubo')
    let h = execute(createHistory(createProject()), cmd)
    const ids = Object.keys(h.present.scene.nodes)
    h = redo(undo(h))
    expect(Object.keys(h.present.scene.nodes)).toEqual(ids)
  })

  it('names duplicates uniquely and shares mesh data', () => {
    const add = addPrimitive('cube', 'Cubo')
    let scene = add.apply(createProject().scene)
    const dup = duplicateNodes(scene, add.selectAfter!)
    scene = dup.apply(scene)
    const copy = scene.nodes[dup.selectAfter![0]!]!
    expect(copy.name).toBe('Cubo.001')
    expect(Object.keys(scene.meshes)).toHaveLength(1)
  })

  it('duplicates whole subtrees', () => {
    const parent = createGroupNode('P')
    const child = createGroupNode('C')
    const scene = addNode(addNode(createProject().scene, parent), child, parent.id)
    const dup = duplicateNodes(scene, [parent.id, child.id])
    const next = dup.apply(scene)
    expect(dup.selectAfter).toHaveLength(1) // child is covered by its parent
    expect(Object.keys(next.nodes)).toHaveLength(4)
  })

  it('deletes, renames and reparents', () => {
    const add = addPrimitive('cube', 'Cubo')
    const group = createGroupNode('G')
    let scene = addNode(add.apply(createProject().scene), group)
    const id = add.selectAfter![0]!
    scene = renameNode(id, 'Caja').apply(scene)
    expect(scene.nodes[id]!.name).toBe('Caja')
    scene = moveNode(id, group.id).apply(scene)
    expect(scene.nodes[group.id]!.children).toEqual([id])
    scene = deleteNodes([group.id]).apply(scene)
    expect(scene.nodes).toEqual({})
  })
})
