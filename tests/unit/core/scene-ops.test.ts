import { describe, expect, it } from 'vitest'
import { createGroupNode, createMaterial, createMeshNode, emptyScene } from '@/core/project/factory'
import { addNode, descendants, putMaterial, putMesh, removeNodes, reparent, sceneStats, setTransform, uniqueName } from '@/core/project/scene-ops'
import { createCube } from '@/geometry/primitives'

function cubeScene() {
  const mat = createMaterial()
  const node = createMeshNode('Cube', 'm1', mat.id)
  const scene = addNode(putMaterial(putMesh(emptyScene(), 'm1', createCube()), mat), node)
  return { scene, node, mat }
}

describe('scene-ops', () => {
  it('adds root nodes without mutating the input', () => {
    const before = emptyScene()
    const after = addNode(before, createGroupNode('G'))
    expect(before.rootIds).toHaveLength(0)
    expect(after.rootIds).toHaveLength(1)
  })

  it('nests children and lists descendants', () => {
    const a = createGroupNode('A')
    const b = createGroupNode('B')
    const c = createGroupNode('C')
    let s = addNode(emptyScene(), a)
    s = addNode(s, b, a.id)
    s = addNode(s, c, b.id)
    expect(descendants(s, a.id)).toEqual([b.id, c.id])
    expect(s.nodes[c.id]!.parentId).toBe(b.id)
  })

  it('removes nodes with their subtree and garbage-collects meshes/materials', () => {
    const { scene, node } = cubeScene()
    const after = removeNodes(scene, [node.id])
    expect(after.nodes).toEqual({})
    expect(after.meshes).toEqual({})
    expect(after.materials).toEqual({})
  })

  it('keeps shared references for untouched parts (structural sharing)', () => {
    const { scene, node } = cubeScene()
    const moved = setTransform(scene, node.id, { position: [1, 2, 3] })
    expect(moved.meshes).toBe(scene.meshes)
    expect(moved.nodes[node.id]!.transform.position).toEqual([1, 2, 3])
    expect(scene.nodes[node.id]!.transform.position).toEqual([0, 0, 0])
  })

  it('reparents and refuses cycles', () => {
    const a = createGroupNode('A')
    const b = createGroupNode('B')
    let s = addNode(addNode(emptyScene(), a), b)
    s = reparent(s, b.id, a.id)
    expect(s.rootIds).toEqual([a.id])
    expect(s.nodes[a.id]!.children).toEqual([b.id])
    expect(reparent(s, a.id, b.id)).toBe(s)
  })

  it('generates unique names', () => {
    const { scene } = cubeScene()
    expect(uniqueName(scene, 'Cube')).toBe('Cube.001')
    expect(uniqueName(scene, 'Sphere')).toBe('Sphere')
  })

  it('computes stats', () => {
    expect(sceneStats(cubeScene().scene)).toEqual({ objects: 1, vertices: 24, triangles: 12, points: 0 })
  })
})
