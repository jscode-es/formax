import { describe, expect, it } from 'vitest'
import { importContent } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { ImportError, importModel } from '@/io/importers/import-model'

const enc = (s: string) => new TextEncoder().encode(s)

const OBJ = `
o Tri
v 0 0 0
v 1 0 0
v 0 1 0
f 1 2 3
o Quad
v 0 0 1
v 1 0 1
v 1 1 1
v 0 1 1
f 4 5 6 7
`

const STL = `solid t
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1 0 0
  vertex 0 1 0
 endloop
endfacet
endsolid t`

describe('importModel', () => {
  it('imports OBJ objects as meshes under a group', async () => {
    const content = await importModel(enc(OBJ), 'shapes.obj')
    const meshes = content.nodes.filter((n) => n.kind === 'mesh')
    expect(meshes.map((m) => m.name).sort()).toEqual(['Quad', 'Tri'])
    expect(content.rootIds).toHaveLength(1)
    expect(content.nodes.find((n) => n.id === content.rootIds[0])?.name).toBe('shapes')
  })

  it('imports a single-mesh STL directly (no wrapper group)', async () => {
    const content = await importModel(enc(STL), 'part.stl')
    expect(content.nodes).toHaveLength(1)
    expect(content.nodes[0]!.kind).toBe('mesh')
    expect(content.nodes[0]!.name).toBe('part')
    const mesh = Object.values(content.meshes)[0]!
    expect(mesh.positions.length).toBe(9)
    expect(mesh.indices.length).toBe(3)
  })

  it('adds everything in one undoable command', async () => {
    const content = await importModel(enc(OBJ), 'shapes.obj')
    const scene = importContent(content, 'shapes.obj').apply(createProject().scene)
    expect(Object.keys(scene.nodes)).toHaveLength(3)
    expect(scene.rootIds).toHaveLength(1)
    expect(Object.keys(scene.meshes)).toHaveLength(2)
  })

  it('rejects unknown formats', async () => {
    await expect(importModel(enc('x'), 'file.xyz')).rejects.toBeInstanceOf(ImportError)
  })
})
