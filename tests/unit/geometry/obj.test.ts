import { describe, expect, it } from 'vitest'
import { meshToObj, objToMesh } from '@/geometry/mesh/obj'

describe('OBJ exchange', () => {
  it('round-trips triangles and reads quads, slashes and negative indices', () => {
    const mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]), indices: new Uint32Array([0, 1, 2]) }
    const back = objToMesh(meshToObj(mesh))
    expect(Array.from(back.positions)).toEqual(Array.from(mesh.positions))
    expect(Array.from(back.indices)).toEqual([0, 1, 2])
    const quad = objToMesh(new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvn 0 0 1\nf 1//1 2//1 3//1 4//1\nf -4 -3 -2\n'))
    expect(quad.quads).toBe(1)
    expect(quad.triangles).toBe(1)
    expect(Array.from(quad.indices)).toEqual([0, 1, 2, 0, 2, 3, 0, 1, 2])
  })
})
