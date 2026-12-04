import { describe, expect, it } from 'vitest'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { createCube, createSphere, createTorus } from '@/geometry/primitives'
import { analyzeMesh } from '@/geometry/repair/analyze'
import { voxelRemesh } from '@/geometry/remesh/voxel-remesh'

/** Two overlapping cubes as separate pieces (what voxel remesh is for: union + clean topology). */
function overlappingCubes(): MeshData {
  const a = createCube(1)
  const b = createCube(1)
  const n = a.positions.length / 3
  const positions = new Float32Array(a.positions.length * 2)
  positions.set(a.positions)
  for (let i = 0; i < b.positions.length; i += 3) positions.set([b.positions[i]! + 0.5, b.positions[i + 1]! + 0.5, b.positions[i + 2]!], a.positions.length + i)
  return { positions, indices: Uint32Array.from([...a.indices, ...Array.from(b.indices, (v) => v + n)]) }
}

describe('voxelRemesh', () => {
  it('rebuilds a cube as a closed, outward solid of about the same volume', () => {
    const { mesh } = voxelRemesh(createCube(1), { voxelSize: 0.05 })
    const r = analyzeMesh(mesh)
    expect(r.watertight).toBe(true)
    expect(r.components).toBe(1)
    expect(r.volume).toBeGreaterThan(0.9)
    expect(r.volume).toBeLessThan(1.1)
  })

  it('keeps the hole of a torus and the volume of a sphere', () => {
    const torus = analyzeMesh(voxelRemesh(createTorus(0.5, 0.2, 24, 48), { voxelSize: 0.03 }).mesh)
    expect(torus.watertight).toBe(true)
    expect(torus.components).toBe(1)
    const sphere = analyzeMesh(voxelRemesh(createSphere(0.5, 48, 24), { voxelSize: 0.03 }).mesh)
    const exact = (4 / 3) * Math.PI * 0.125
    expect(Math.abs(sphere.volume - exact) / exact).toBeLessThan(0.05)
  })

  it('merges overlapping pieces into one solid', () => {
    const r = analyzeMesh(voxelRemesh(overlappingCubes(), { voxelSize: 0.05 }).mesh)
    expect(r.watertight).toBe(true)
    expect(r.components).toBe(1)
    // Union volume: 2 − overlap (0.5 × 0.5 × 1).
    expect(r.volume).toBeGreaterThan(1.6)
    expect(r.volume).toBeLessThan(1.9)
  })

  it('hollows a solid into an outer and an inner wall', () => {
    const r = analyzeMesh(voxelRemesh(createCube(1), { voxelSize: 0.04, shellThickness: 0.12 }).mesh)
    expect(r.watertight).toBe(true)
    expect(r.components).toBe(2)
    // Shell volume ≈ 1 − 0.76³.
    expect(r.volume).toBeGreaterThan(0.45)
    expect(r.volume).toBeLessThan(0.65)
  })

  it('grows the voxel size to respect the grid budget', () => {
    const res = voxelRemesh(createCube(1), { voxelSize: 0.001, maxVoxels: 100_000 })
    expect(res.voxelSize).toBeGreaterThan(0.001)
    expect(res.grid[0] * res.grid[1] * res.grid[2]).toBeLessThanOrEqual(100_000)
  })
})
