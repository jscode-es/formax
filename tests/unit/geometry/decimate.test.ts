import { beforeAll, describe, expect, it } from 'vitest'
import { decimate, generateLods, simplifierReady } from '@/geometry/optimization/decimate'
import { createSphere, createTorus } from '@/geometry/primitives'

beforeAll(async () => {
  await simplifierReady()
})

const tris = (m: { indices: Uint32Array }) => m.indices.length / 3

describe('decimate', () => {
  it('reaches the requested ratio and keeps a valid, compact mesh', () => {
    const sphere = createSphere(0.5, 64, 32)
    const { mesh, error } = decimate(sphere, { ratio: 0.25 })
    expect(tris(mesh)).toBeLessThanOrEqual(Math.ceil(tris(sphere) * 0.25))
    expect(tris(mesh)).toBeGreaterThan(tris(sphere) * 0.15)
    expect(error).toBeLessThan(0.05)
    const vertices = mesh.positions.length / 3
    expect(Math.max(...mesh.indices)).toBeLessThan(vertices)
    expect(new Set(mesh.indices).size).toBe(vertices) // no unused vertices
    expect(mesh.uvs?.length).toBe(vertices * 2)
    expect(mesh.normals?.length).toBe(mesh.positions.length)
  })

  it('accepts a target triangle count and leaves small meshes alone', () => {
    const torus = createTorus(0.5, 0.2, 32, 96)
    expect(tris(decimate(torus, { targetTriangles: 1000 }).mesh)).toBeLessThanOrEqual(1000)
    const small = createSphere(0.5, 8, 4)
    expect(decimate(small, { targetTriangles: 1e6 }).mesh).toBe(small)
  })

  it('keeps the shape within its bounds', () => {
    const sphere = createSphere(0.5, 64, 32)
    const { mesh } = decimate(sphere, { ratio: 0.1 })
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const r = Math.hypot(mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!)
      expect(r).toBeLessThan(0.51)
      expect(r).toBeGreaterThan(0.4)
    }
  })

  it('builds a decreasing LOD chain', () => {
    const sphere = createSphere(0.5, 64, 32)
    const lods = generateLods(sphere, 3, 0.5)
    expect(lods).toHaveLength(3)
    let last = tris(sphere)
    for (const l of lods) {
      expect(tris(l.mesh)).toBeLessThan(last)
      last = tris(l.mesh)
    }
  })
})
