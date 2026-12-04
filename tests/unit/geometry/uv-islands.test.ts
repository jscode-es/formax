import { describe, expect, it } from 'vitest'
import { createCube } from '@/geometry/primitives'
import { islandInfo, transformIslands, uvCoverage } from '@/geometry/uv/island-ops'
import { uvIslands } from '@/geometry/uv/unwrap'

describe('UV island ops', () => {
  const cube = createCube(1)
  const islands = islandInfo(cube, uvIslands(cube))

  it('finds the islands with their vertices and bounds', () => {
    expect(islands.length).toBeGreaterThan(0)
    for (const is of islands) {
      expect(is.verts.length).toBeGreaterThan(2)
      expect(is.bounds.max[0]).toBeGreaterThanOrEqual(is.bounds.min[0])
    }
  })

  it('moves only the selected island', () => {
    const out = transformIslands(cube.uvs!, islands, [0], { kind: 'translate', du: 0.25, dv: -0.5 })
    const moved = new Set(islands[0]!.verts)
    for (let v = 0; v < cube.uvs!.length / 2; v++) {
      const du = out[v * 2]! - cube.uvs![v * 2]!
      const dv = out[v * 2 + 1]! - cube.uvs![v * 2 + 1]!
      if (moved.has(v)) {
        expect(du).toBeCloseTo(0.25)
        expect(dv).toBeCloseTo(-0.5)
      } else expect(du === 0 && dv === 0).toBe(true)
    }
  })

  it('rotating four times by 90° and flipping twice give the original layout back', () => {
    let uv = cube.uvs!
    let is = islands
    for (let i = 0; i < 4; i++) {
      uv = transformIslands(uv, is, [0], { kind: 'rotate', angle: Math.PI / 2 })
      is = islandInfo({ ...cube, uvs: uv }, uvIslands(cube))
    }
    uv = transformIslands(transformIslands(uv, is, [0], { kind: 'flip', axis: 'u' }), is, [0], { kind: 'flip', axis: 'u' })
    for (let i = 0; i < uv.length; i++) expect(uv[i]!).toBeCloseTo(cube.uvs![i]!, 4)
  })

  it('scaling changes the covered area by factor²', () => {
    const all = islands.map((_, i) => i)
    const before = uvCoverage(cube)
    const after = uvCoverage({ ...cube, uvs: transformIslands(cube.uvs!, islands, all, { kind: 'scale', factor: 0.5 }) })
    expect(after).toBeCloseTo(before * 0.25, 4)
  })
})
