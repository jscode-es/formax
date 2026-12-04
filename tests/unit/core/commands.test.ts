import { describe, expect, it } from 'vitest'
import { addCamera, addLight, addPrimitive, addThreePointLights, deleteNodes, duplicateNodes, moveNode, renameNode, setMaterialMaps, setTransforms } from '@/core/commands/scene-commands'
import { createTexture } from '@/core/project/factory'
import { createCanvas, deleteCanvas, renameCanvas, updateCanvas } from '@/core/commands/canvas-commands'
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

  it('moves several nodes in one undo step, merging a whole gizmo drag', () => {
    const a = addPrimitive('cube', 'A')
    const b = addPrimitive('cube', 'B')
    let h = execute(execute(createHistory(createProject()), a), b)
    const [ia, ib] = [a.selectAfter![0]!, b.selectAfter![0]!]
    const before = h.past.length
    const start = h.present.scene.nodes[ia]!.transform.position
    h = execute(h, setTransforms([{ id: ia, transform: { position: [1, 0, 0] } }, { id: ib, transform: { position: [2, 0, 0] } }], 'gizmo:x'))
    h = execute(h, setTransforms([{ id: ia, transform: { position: [3, 0, 0] } }, { id: ib, transform: { position: [4, 0, 0] } }], 'gizmo:x'))
    expect(h.past.length).toBe(before + 1)
    expect(h.present.scene.nodes[ia]!.transform.position).toEqual([3, 0, 0])
    expect(h.present.scene.nodes[ib]!.transform.position).toEqual([4, 0, 0])
    h = undo(h)
    expect(h.present.scene.nodes[ia]!.transform.position).toEqual(start)
  })

  it('stores paint layers with the flattened map and keeps their textures alive', () => {
    const add = addPrimitive('cube', 'A')
    let h = execute(createHistory(createProject()), add)
    const id = add.selectAfter![0]!
    const flat = createTexture('flat', 'image/png', new Uint8Array([1]))
    const base = createTexture('base', 'image/png', new Uint8Array([2]))
    const layer = createTexture('layer', 'image/png', new Uint8Array([3]))
    const set = { base: base.id, layers: [{ id: 'l', name: 'L', texture: layer.id, opacity: 1, visible: true, blend: 'normal' as const }] }
    h = execute(h, setMaterialMaps(id, [{ slot: 'albedo', texture: flat }], 'history.paint', { baseColor: '#ffffff' }, [{ slot: 'albedo', set, extraTextures: [base, layer] }]))
    const node = h.present.scene.nodes[id]!
    const mat = node.kind === 'mesh' ? h.present.scene.materials[node.materialId]! : null
    expect(mat!.maps.albedo).toBe(flat.id)
    expect(mat!.baseColor).toBe('#ffffff')
    expect(mat!.paintLayers?.albedo).toEqual(set)
    expect(Object.keys(h.present.scene.textures).sort()).toEqual([flat.id, base.id, layer.id].sort())
    // A plain new map for the channel drops its layers (and their textures).
    const other = createTexture('other', 'image/png', new Uint8Array([4]))
    h = execute(h, setMaterialMaps(id, [{ slot: 'albedo', texture: other }]))
    const node2 = h.present.scene.nodes[id]!
    const mat2 = node2.kind === 'mesh' ? h.present.scene.materials[node2.materialId]! : null
    expect(mat2!.paintLayers?.albedo).toBeUndefined()
    expect(Object.keys(h.present.scene.textures)).toEqual([other.id])
  })

  it('adds lights, cameras and a three-point rig', () => {
    let scene = createProject().scene
    const light = addLight('spot', 'Foco')
    scene = light.apply(scene)
    const l = scene.nodes[light.selectAfter![0]!]!
    expect(l.kind === 'light' && l.lightType).toBe('spot')
    const cam = addCamera('Cámara', { position: [1, 2, 3] }, 35)
    scene = cam.apply(scene)
    const c = scene.nodes[cam.selectAfter![0]!]!
    expect(c.kind === 'camera' && c.fov).toBe(35)
    expect(c.transform.position).toEqual([1, 2, 3])
    const rig = addThreePointLights({ group: 'G', key: 'K', fill: 'F', rim: 'R' })
    scene = rig.apply(scene)
    const g = scene.nodes[rig.selectAfter![0]!]!
    expect(g.children.map((id) => scene.nodes[id]!.name)).toEqual(['K', 'F', 'R'])
  })

  it('keeps 2D canvases and their layer textures through edits', () => {
    const t1 = createTexture('l1', 'image/png', new Uint8Array([1]))
    const canvas = { id: 'c', name: 'C', width: 4, height: 4, layers: [{ id: 'l', name: 'L', texture: t1.id, opacity: 1, visible: true, blend: 'normal' as const }] }
    let h = execute(createHistory(createProject()), createCanvas(canvas, [t1]))
    expect(h.present.scene.textures[t1.id]).toBeDefined()
    // Any other command (which collects unused assets) keeps them.
    h = execute(h, addPrimitive('cube', 'A'))
    expect(h.present.scene.textures[t1.id]).toBeDefined()
    const t2 = createTexture('l2', 'image/png', new Uint8Array([2]))
    h = execute(h, updateCanvas({ ...canvas, layers: [{ ...canvas.layers[0]!, texture: t2.id }] }, [t2]))
    expect(h.present.scene.textures[t1.id]).toBeUndefined()
    expect(h.present.scene.textures[t2.id]).toBeDefined()
    h = execute(h, renameCanvas('c', 'Nuevo'))
    expect(h.present.scene.canvases!.c!.name).toBe('Nuevo')
    h = execute(h, deleteCanvas('c'))
    expect(h.present.scene.canvases!.c).toBeUndefined()
    expect(h.present.scene.textures[t2.id]).toBeUndefined()
    h = undo(h)
    expect(h.present.scene.canvases!.c!.name).toBe('Nuevo')
  })
})

