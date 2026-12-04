import { describe, expect, it } from 'vitest'
import { analyzeMesh } from '@/geometry/repair/analyze'
import { reconstructSurface } from '@/geometry/points/reconstruct'

/** Points on a sphere of radius r (Fibonacci lattice), optionally with normals. */
function spherePoints(n: number, r = 1, withNormals = false) {
  const positions = new Float32Array(n * 3)
  const normals = new Float32Array(n * 3)
  const g = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n
    const rad = Math.sqrt(1 - y * y)
    const nv = [Math.cos(g * i) * rad, y, Math.sin(g * i) * rad]
    positions.set(nv.map((c) => c * r), i * 3)
    normals.set(nv, i * 3)
  }
  return withNormals ? { positions, normals } : { positions }
}

describe('surface reconstruction from points', () => {
  it('rebuilds a closed sphere from bare points (estimated normals)', () => {
    const r = reconstructSurface(spherePoints(4000))
    expect(r.estimatedNormals).toBe(true)
    expect(r.mesh.indices.length).toBeGreaterThan(300)
    // Vertices lie on the sphere and the mesh is closed.
    let worst = 0
    for (let v = 0; v < r.mesh.positions.length / 3; v++) worst = Math.max(worst, Math.abs(Math.hypot(r.mesh.positions[v * 3]!, r.mesh.positions[v * 3 + 1]!, r.mesh.positions[v * 3 + 2]!) - 1))
    expect(worst).toBeLessThan(r.voxelSize * 1.5)
    const report = analyzeMesh(r.mesh)
    expect(report.watertight).toBe(true)
    expect(report.volume).toBeGreaterThan(0) // outward-facing
  })

  it('uses the scanner normals when the cloud has them', () => {
    const r = reconstructSurface(spherePoints(3000, 2, true))
    expect(r.estimatedNormals).toBe(false)
    expect(r.mesh.positions.length).toBeGreaterThan(0)
  })
})
