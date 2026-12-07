import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { writeObj } from '@/io/exporters/obj-writer'
import { objToMesh } from '@/geometry/mesh/obj'
import { createCube, createTorus } from '@/geometry/primitives'
import type { MeshData } from '@/geometry/mesh/mesh-data'

function meshOf(data: MeshData, name: string): THREE.Mesh {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
  if (data.normals) g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3))
  if (data.uvs) g.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2))
  g.setIndex(new THREE.BufferAttribute(data.indices, 1))
  if (data.quads) g.userData.quads = data.quads
  const m = new THREE.Mesh(g)
  m.name = name
  return m
}

describe('OBJ writer', () => {
  it('writes quads as quads, with UVs and normals, for several meshes', () => {
    const root = new THREE.Group()
    const torus = createTorus()
    root.add(meshOf(createCube(), 'Cubo'), meshOf(torus, 'Mi toroide'))
    const text = writeObj(root)
    expect(text).toContain('o Cubo')
    expect(text).toContain('o Mi_toroide')
    const faces = text.split('\n').filter((l) => l.startsWith('f '))
    expect(faces).toHaveLength(6 + torus.indices.length / 6)
    expect(faces.every((f) => f.split(' ').length === 5)).toBe(true) // all quads
    expect(faces[0]).toMatch(/^f \d+\/\d+\/\d+ /)
    const back = objToMesh(new TextEncoder().encode(text))
    expect(back.quads).toBe(faces.length)
    expect(back.positions.length).toBe((24 + torus.positions.length / 3) * 3)
  })

  it('applies the world transform and keeps faces outwards when mirrored', () => {
    const root = new THREE.Group()
    const cube = meshOf(createCube(), 'C')
    cube.position.set(10, 0, 0)
    cube.scale.set(-1, 1, 1)
    root.add(cube)
    const plain = new THREE.Group()
    plain.add(meshOf(createCube(), 'C'))
    const mirrored = writeObj(root).split('\n')
    const normal = writeObj(plain).split('\n')
    const xs = mirrored.filter((l) => l.startsWith('v ')).map((l) => Number(l.split(' ')[1]))
    expect(Math.min(...xs)).toBeCloseTo(9.5)
    // Same first face, walked the other way round.
    const f = (lines: string[]) => lines.find((l) => l.startsWith('f '))!.split(' ').slice(1).map((r) => r.split('/')[0])
    expect(f(mirrored)).toEqual([...f(normal)].reverse())
  })
})

describe('OBJ UV convention', () => {
  it('writes V flipped (bottom-left origin) and reads it back to ours', async () => {
    const { importModel } = await import('@/io/importers/import-model')
    const root = new THREE.Group()
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0.25, 1, 0.25, 0, 1]), 2))
    root.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial()))
    root.updateMatrixWorld(true)
    const text = writeObj(root)
    expect(text).toContain('vt 0 0.75')
    const content = await importModel(new TextEncoder().encode(text), 'tri.obj')
    const mesh = Object.values(content.meshes)[0]!
    expect(mesh.uvs![1]).toBeCloseTo(0.25)
  })
})
