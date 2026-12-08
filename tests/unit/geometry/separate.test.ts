import { describe, expect, it } from 'vitest'
import { joinMeshes } from '@/geometry/mesh/join'
import { separatePieces } from '@/geometry/mesh/separate'
import { createCube, createSphere } from '@/geometry/primitives'
import { composeTRS } from '@/geometry/mesh/transform'

const at = (x: number) => composeTRS({ position: [x, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
const tris = (m: { indices: Uint32Array }) => m.indices.length / 3

describe('separatePieces', () => {
  it('returns the same mesh when it is one piece, even with UV seams', () => {
    const sphere = createSphere(0.5, 16, 8) // its seam duplicates vertices
    expect(separatePieces(sphere)).toEqual([sphere])
  })

  it('splits two objects apart, largest first, keeping UVs and positions', () => {
    const big = createSphere(0.5, 16, 8)
    const small = createCube(1)
    const both = joinMeshes([{ mesh: small, matrix: at(0) }, { mesh: big, matrix: at(5) }]).mesh
    const parts = separatePieces(both)
    expect(parts.map(tris)).toEqual([tris(big), tris(small)])
    expect(parts[0]!.uvs?.length).toBe((parts[0]!.positions.length / 3) * 2)
    const xs = Array.from(parts[0]!.positions).filter((_, i) => i % 3 === 0)
    expect(Math.min(...xs)).toBeGreaterThan(4)
    for (const p of parts) expect(Math.max(...p.indices)).toBe(p.positions.length / 3 - 1)
  })

  it('keeps shells that touch together and separates what is apart (gap)', () => {
    const cube = createCube(1)
    // A "shoe" of two overlapping shells at x = 0, another one at x = 4.
    const mesh = joinMeshes([{ mesh: cube, matrix: at(0) }, { mesh: cube, matrix: at(0.6) }, { mesh: cube, matrix: at(4) }, { mesh: cube, matrix: at(4.6) }]).mesh
    expect(separatePieces(mesh)).toHaveLength(4)
    const pairs = separatePieces(mesh, { gap: 0.01 })
    expect(pairs.map(tris)).toEqual([tris(cube) * 2, tris(cube) * 2])
  })

  it('sends tiny floating shells to the nearest piece', () => {
    const cube = createCube(1)
    const speck: typeof cube = { positions: new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0]), indices: new Uint32Array([0, 1, 2]) }
    const mesh = joinMeshes([{ mesh: cube, matrix: at(0) }, { mesh: cube, matrix: at(4) }, { mesh: speck, matrix: at(4.8) }]).mesh
    const parts = separatePieces(mesh, { minTriangles: 4 })
    expect(parts).toHaveLength(2)
    expect(parts.map(tris).sort()).toEqual([tris(cube), tris(cube) + 1].sort())
  })
})
