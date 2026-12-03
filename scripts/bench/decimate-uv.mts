/**
 * PoC 8 with UVs: meshoptimizer simplifyWithAttributes on a 1M-triangle sphere with a UV seam.
 *   node --import ./scripts/bench/register.mjs scripts/bench/decimate-uv.mts
 * meshoptimizer is only present transitively (via @types/three); ADR 0010 adds it as a real
 * dependency when B10.1 is implemented.
 */
import { createSphere } from '../../src/geometry/primitives.ts'
import { MeshoptSimplifier } from 'meshoptimizer'
await MeshoptSimplifier.ready
const m = createSphere(0.5, 1000, 500)
const tris = m.indices.length / 3
const t = performance.now()
const [res, err] = MeshoptSimplifier.simplifyWithAttributes(m.indices, m.positions, 3, m.uvs!, 2, [1, 1], null, 50000 * 3, 0.01)
const ms = performance.now() - t
// UV seam check: vertices on the u=0/u=1 seam keep their original UV (no attribute blending across the seam).
const used = new Set(res); let seamVerts = 0
for (const v of used) { const u = m.uvs![v * 2]!; if (u === 0 || u === 1) seamVerts++ }
console.log(JSON.stringify({ fromTris: tris, toTris: res.length / 3, ms: +ms.toFixed(1), relError: +err.toExponential(2), seamVertsKept: seamVerts }))
