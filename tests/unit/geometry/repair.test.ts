import { describe, expect, it } from 'vitest'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { createCube, createSphere } from '@/geometry/primitives'
import { analyzeMesh } from '@/geometry/repair/analyze'
import { repairMesh } from '@/geometry/repair/repair'

const withIndices = (m: MeshData, indices: number[]): MeshData => ({ ...m, indices: Uint32Array.from(indices) })

/** A tiny detached triangle far away (scan/AI debris). */
function withDebris(m: MeshData): MeshData {
  const base = m.positions.length / 3
  const positions = new Float32Array(m.positions.length + 9)
  positions.set(m.positions)
  positions.set([5, 5, 5, 5.01, 5, 5, 5, 5.01, 5], m.positions.length)
  const uvs = m.uvs ? new Float32Array(m.uvs.length + 6) : undefined
  if (uvs && m.uvs) uvs.set(m.uvs)
  return { positions, ...(uvs ? { uvs } : {}), indices: Uint32Array.from([...m.indices, base, base + 1, base + 2]) }
}

describe('analyzeMesh', () => {
  it('a cube is a watertight solid with the right volume (seams do not count as holes)', () => {
    const r = analyzeMesh(createCube(1))
    expect(r.watertight).toBe(true)
    expect(r.openEdges).toBe(0)
    expect(r.components).toBe(1)
    expect(r.volume).toBeGreaterThan(0.999)
    expect(r.volume).toBeLessThan(1.001)
    expect(r.size).toEqual([1, 1, 1])
  })

  it('finds holes, flipped faces and debris', () => {
    const cube = createCube(1)
    const idx = Array.from(cube.indices)
    const holed = analyzeMesh(withIndices(cube, idx.slice(3)))
    expect(holed.watertight).toBe(false)
    expect(holed.openEdges).toBe(3)
    expect(holed.holes).toBe(1)

    const flipped = [...idx]
    ;[flipped[1], flipped[2]] = [flipped[2]!, flipped[1]!]
    expect(analyzeMesh(withIndices(cube, flipped)).flippedEdges).toBeGreaterThan(0)

    const sphere = createSphere(0.5, 32, 16)
    const debris = analyzeMesh(withDebris(sphere))
    expect(debris.components).toBe(2)
    expect(debris.smallComponents).toBe(1)
  })
})

describe('repairMesh', () => {
  it('closes a hole, fixes winding and removes debris', () => {
    const cube = createCube(1)
    const idx = Array.from(cube.indices)
    ;[idx[4], idx[5]] = [idx[5]!, idx[4]!] // flip the second triangle
    const broken = withDebris(withIndices(cube, idx.slice(0, 3).concat(idx.slice(6)).concat(idx.slice(3, 6)).slice(3)))
    const before = analyzeMesh(broken)
    expect(before.watertight).toBe(false)
    // A 12-triangle cube: the debris is 1/11 of it, so raise the "small piece" threshold.
    const { mesh, report } = repairMesh(broken, { smallComponentRatio: 0.2 })
    const after = analyzeMesh(mesh)
    expect(after.watertight).toBe(true)
    expect(after.components).toBe(1)
    expect(after.volume).toBeGreaterThan(0.99)
    expect(report.filledHoles).toBe(1)
    expect(report.removedComponents).toBe(1)
    expect(mesh.uvs?.length).toBe((mesh.positions.length / 3) * 2)
  })

  it('turns an inside-out mesh the right way out', () => {
    const cube = createCube(1)
    const idx = Array.from(cube.indices)
    for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2]!, idx[t + 1]!]
    const inverted = withIndices(cube, idx)
    expect(analyzeMesh(inverted).volume).toBeLessThan(0)
    const { mesh } = repairMesh(inverted)
    expect(analyzeMesh(mesh).volume).toBeGreaterThan(0.99)
  })

  it('leaves a healthy mesh unchanged in shape', () => {
    const cube = createCube(1)
    const { mesh, report } = repairMesh(cube)
    expect(report).toEqual({ removedTriangles: 0, removedComponents: 0, flippedTriangles: 0, filledHoles: 0 })
    expect(mesh.indices.length).toBe(cube.indices.length)
  })
})
