import { describe, expect, it } from 'vitest'
import { polygonEdges, polygonFaces, quadCount, quadLoop } from '@/geometry/mesh/quads'
import { objToMesh } from '@/geometry/mesh/obj'
import { createCube, createPlane, createSphere, createTorus } from '@/geometry/primitives'

describe('quads', () => {
  it('recovers the loop of a quad split along either diagonal', () => {
    expect(quadLoop(Uint32Array.from([0, 1, 2, 0, 2, 3]), 0)).toEqual([1, 2, 3, 0])
    expect(quadLoop(Uint32Array.from([1, 2, 3, 1, 3, 0]), 0)).toEqual([2, 3, 0, 1])
  })

  it('rejects pairs that are not a quad', () => {
    expect(quadLoop(Uint32Array.from([0, 1, 2, 3, 4, 5]), 0)).toBeNull() // no shared edge
    expect(quadLoop(Uint32Array.from([0, 1, 2, 0, 3, 2]), 0)).toBeNull() // shared edge, flipped winding
    expect(quadLoop(Uint32Array.from([0, 1, 2]), 0)).toBeNull() // no second triangle
  })

  it('turns flagged pairs into polygons and ignores stale flags', () => {
    const indices = Uint32Array.from([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9])
    const faces = polygonFaces({ indices, quads: Uint8Array.from([1, 0, 1, 0]) })
    expect([...faces.sizes]).toEqual([4, 3, 3]) // the second flag points at two unrelated triangles
    expect([...faces.loops.subarray(0, 4)]).toEqual([1, 2, 3, 0])
    // Flags of the wrong length are ignored.
    expect([...polygonFaces({ indices, quads: Uint8Array.from([1]) }).sizes]).toEqual([3, 3, 3, 3])
  })

  it('leaves quad diagonals out of the edges', () => {
    const quad = { indices: Uint32Array.from([0, 1, 2, 0, 2, 3]), quads: Uint8Array.from([1, 0]) }
    expect(polygonEdges(quad).length / 2).toBe(4)
    expect(polygonEdges({ indices: quad.indices }).length / 2).toBe(5)
  })

  it('reads OBJ quads as flagged pairs', () => {
    const obj = objToMesh(new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 2 0 0\nf 1 2 3 4\nf 2 5 3\n'))
    const faces = polygonFaces({ indices: obj.indices, quads: obj.quadFlags })
    expect([...faces.sizes]).toEqual([4, 3])
    expect([...faces.loops.subarray(0, 4)]).toEqual([1, 2, 3, 0]) // the file's loop, rotated
  })

  it('builds primitives with quads where the surface is quads', () => {
    expect(quadCount(createCube())).toBe(6)
    expect(quadCount(createPlane())).toBeGreaterThan(0)
    const torus = createTorus()
    expect(quadCount(torus) * 2).toBe(torus.indices.length / 3) // all quads
    const sphere = createSphere()
    const faces = polygonFaces(sphere)
    expect(faces.sizes.filter((s) => s === 3).length).toBeGreaterThan(0) // pole fans stay triangles
    expect(faces.sizes.filter((s) => s === 4).length).toBeGreaterThan(0)
  })
})
