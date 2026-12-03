import { describe, expect, it } from 'vitest'
import { edges, faceNormal, fromMeshData, selectionVertices, toMeshData, vertexCount } from '@/geometry/edit/edit-mesh'
import { deleteFaces, extrudeFaces, insetFaces, loopCut, translateVertices } from '@/geometry/edit/edit-ops'
import { createCube, createPlane } from '@/geometry/primitives'

const cube = () => fromMeshData(createCube())

/** Closed manifold check: every edge shared by exactly two faces with opposite directions. */
function isClosedManifold(e: ReturnType<typeof cube>) {
  const dir = new Map<string, number>()
  for (const loop of e.faces) {
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length]!
      dir.set(`${a}>${b}`, (dir.get(`${a}>${b}`) ?? 0) + 1)
    })
  }
  for (const [k, n] of dir) {
    const [a, b] = k.split('>')
    if (n !== 1 || dir.get(`${b}>${a}`) !== 1) return false
  }
  return true
}

describe('EditMesh', () => {
  it('rebuilds a cube as 8 vertices, 6 quads, 12 edges', () => {
    const e = cube()
    expect(vertexCount(e)).toBe(8)
    expect(e.faces).toHaveLength(6)
    expect(e.faces.every((f) => f.length === 4)).toBe(true)
    expect(edges(e)).toHaveLength(12)
    expect(isClosedManifold(e)).toBe(true)
  })

  it('round-trips to triangles with a face map', () => {
    const { mesh, faceOfTriangle } = toMeshData(cube())
    expect(mesh.indices.length / 3).toBe(12)
    expect(new Set(faceOfTriangle).size).toBe(6)
  })

  it('moves vertices', () => {
    const e = cube()
    const moved = translateVertices(e, [0], [1, 0, 0])
    expect(moved.positions[0]).toBe(e.positions[0]! + 1)
    expect(e.positions[0]).not.toBe(moved.positions[0]) // input untouched
  })

  it('extrudes a face keeping the mesh closed', () => {
    const e = cube()
    const top = e.faces.findIndex((_, f) => faceNormal(e, f)[1] > 0.9)
    const { mesh, faces } = extrudeFaces(e, [top], 1)
    expect(vertexCount(mesh)).toBe(12)
    expect(mesh.faces).toHaveLength(10)
    expect(isClosedManifold(mesh)).toBe(true)
    const y = selectionVertices(mesh, 'face', faces).map((v) => mesh.positions[v * 3 + 1]!)
    expect(Math.min(...y)).toBeCloseTo(1.5)
  })

  it('insets a face', () => {
    const e = cube()
    const { mesh } = insetFaces(e, [0], 0.25)
    expect(mesh.faces).toHaveLength(10)
    expect(isClosedManifold(mesh)).toBe(true)
  })

  it('deletes faces and unused vertices', () => {
    const plane = fromMeshData(createPlane(2, 2))
    expect(plane.faces).toHaveLength(4)
    const out = deleteFaces(plane, [0])
    expect(out.faces).toHaveLength(3)
    expect(vertexCount(out)).toBe(8)
  })

  it('loop-cuts a ring of quads around the cube', () => {
    const e = cube()
    const [edge] = edges(e)
    const { mesh, edges: cut } = loopCut(e, edge!)
    expect(cut).toHaveLength(4)
    expect(mesh.faces).toHaveLength(10)
    expect(vertexCount(mesh)).toBe(12)
    expect(isClosedManifold(mesh)).toBe(true)
  })
})
