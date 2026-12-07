import { describe, expect, it } from 'vitest'
import { createCube } from '@/geometry/primitives'
import { analyzeMesh, meshProblemMarkers } from '@/geometry/repair/analyze'

describe('meshProblemMarkers', () => {
  it('finds nothing on a closed cube', () => {
    const m = meshProblemMarkers(createCube(1))
    expect(m.open.length + m.nonManifold.length + m.flipped.length + m.degenerate.length).toBe(0)
  })

  it('marks the same open and flipped edges that analyzeMesh counts', () => {
    const cube = createCube(1)
    // Drop the last face (two triangles) → a square hole of 4 open edges.
    const holed = { ...cube, indices: cube.indices.slice(0, cube.indices.length - 6) }
    const report = analyzeMesh(holed)
    const markers = meshProblemMarkers(holed)
    expect(markers.open.length / 6).toBe(report.openEdges)
    expect(report.openEdges).toBe(4)
    // Flip the first triangle.
    const flipped = Uint32Array.from(cube.indices)
    ;[flipped[1], flipped[2]] = [flipped[2]!, flipped[1]!]
    const f = { ...cube, indices: flipped }
    expect(meshProblemMarkers(f).flipped.length / 6).toBe(analyzeMesh(f).flippedEdges)
  })
})
