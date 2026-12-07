import { describe, expect, it } from 'vitest'
import { joinMeshes } from '@/geometry/mesh/join'
import { composeTRS } from '@/geometry/mesh/transform'
import type { MeshData } from '@/geometry/mesh/mesh-data'

const identity = composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })

/** Unit square in XY (two triangles), facing +Z. */
function square(): MeshData {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  }
}

const cross = (m: MeshData, t: number) => {
  const p = m.positions, i = m.indices
  const a = i[t * 3]! * 3, b = i[t * 3 + 1]! * 3, c = i[t * 3 + 2]! * 3
  const ab = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!]
  const ac = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]
  return [ab[1]! * ac[2]! - ab[2]! * ac[1]!, ab[2]! * ac[0]! - ab[0]! * ac[2]!, ab[0]! * ac[1]! - ab[1]! * ac[0]!]
}

describe('joinMeshes', () => {
  it('concatenates parts moved by their matrices', () => {
    const moved = composeTRS({ position: [1, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
    const { mesh, welded } = joinMeshes([{ mesh: square(), matrix: identity }, { mesh: square(), matrix: moved }])
    expect(welded).toBe(0)
    expect(mesh.positions.length).toBe(24)
    expect(mesh.indices.length).toBe(12)
    expect(Array.from(mesh.positions.slice(12, 15))).toEqual([1, 0, 0])
    expect(Array.from(mesh.indices.slice(6))).toEqual([4, 5, 6, 4, 6, 7])
    expect(mesh.uvs?.length).toBe(16)
  })

  it('welds touching vertices of different parts only', () => {
    const moved = composeTRS({ position: [1, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
    const { mesh, welded } = joinMeshes([{ mesh: square(), matrix: identity }, { mesh: square(), matrix: moved }], 1e-4)
    // The shared edge x = 1 has two vertices.
    expect(welded).toBe(2)
    expect(mesh.positions.length / 3).toBe(6)
    expect(mesh.indices.length).toBe(12)
  })

  it('flips the winding of mirrored parts so faces keep pointing out', () => {
    const mirrored = composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, -1] })
    const rotated = composeTRS({ position: [0, 0, 0], rotation: [0, Math.PI, 0], scale: [1, 1, 1] })
    const { mesh } = joinMeshes([{ mesh: square(), matrix: mirrored }])
    // Mirroring the square in Z turns its front to -Z: winding and normal follow.
    expect(cross(mesh, 0)[2]).toBeLessThan(0)
    const rot = joinMeshes([{ mesh: square(), matrix: rotated }]).mesh
    expect(cross(rot, 0)[2]).toBeLessThan(0)
    expect(rot.normals![2]).toBeCloseTo(-1)
  })

  it('fills missing UVs and offsets polygroups and seams', () => {
    const a = { ...square(), polygroups: new Uint32Array([0, 1]), seams: new Uint32Array([0, 1]) }
    const b: MeshData = { positions: square().positions, indices: square().indices }
    const { mesh } = joinMeshes([{ mesh: a, matrix: identity }, { mesh: b, matrix: identity }])
    expect(mesh.uvs?.length).toBe(16)
    expect(Array.from(mesh.polygroups!)).toEqual([0, 1, 2, 2])
    expect(Array.from(mesh.seams!)).toEqual([0, 1])
  })
})
