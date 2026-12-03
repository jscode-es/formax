/**
 * Sculpting PoC benchmarks (docs/specs/sculpting-evaluation.md §11). CPU side only: build,
 * dab latency, undo, symmetry, BVH comparison and decimation. GPU/FPS are measured in the app.
 *
 *   node --import ./scripts/bench/register.mjs scripts/bench/sculpt-bench.mts <tris> [--bvh] [--decimate]
 */
import { SculptSession } from '../../src/geometry/sculpt/session.ts'
import { drawBrush, smoothBrush, type BrushParams } from '../../src/geometry/sculpt/brush.ts'

const now = () => performance.now()
const mb = (b: number) => Math.round((b / 1048576) * 10) / 10

/** UV sphere with single poles, exactly symmetric in X when width is a multiple of 4. */
function sphere(targetTris: number): { positions: Float32Array; indices: Uint32Array } {
  const h = Math.max(4, Math.round(Math.sqrt(targetTris / 4)))
  const w = Math.max(8, Math.round(h * 2 / 4) * 4)
  const verts = (h - 1) * w + 2
  const positions = new Float32Array(verts * 3)
  positions.set([0, 1, 0], 0)
  let k = 1
  for (let i = 1; i < h; i++) {
    const theta = (Math.PI * i) / h
    for (let j = 0; j < w; j++) {
      const phi = (2 * Math.PI * j) / w
      positions.set([Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)], k * 3)
      k++
    }
  }
  positions.set([0, -1, 0], k * 3)
  const south = k
  const tris: number[] = []
  const ring = (i: number, j: number) => 1 + (i - 1) * w + (j % w)
  for (let j = 0; j < w; j++) tris.push(0, ring(1, j + 1), ring(1, j))
  for (let i = 1; i < h - 1; i++) {
    for (let j = 0; j < w; j++) {
      const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j), d = ring(i + 1, j + 1)
      // Diagonals mirrored across X=0 so the topology is symmetric too.
      if (j < w / 4 || j >= (3 * w) / 4) tris.push(a, b, c, b, d, c)
      else tris.push(a, b, d, a, d, c)
    }
  }
  for (let j = 0; j < w; j++) tris.push(south, ring(h - 1, j), ring(h - 1, j + 1))
  return { positions, indices: Uint32Array.from(tris) }
}

const params = (radius: number, strength = 0.5): BrushParams => ({ radius, strength, hardness: 0.2, invert: false, useMask: false })

function stroke(s: SculptSession, brush: typeof drawBrush, radius: number, dabs: number, phase = 0): { ms: number[]; verts: number[] } {
  const ms: number[] = []
  const verts: number[] = []
  s.beginStroke()
  for (let i = 0; i < dabs; i++) {
    // Arc over the +X/+Z quadrant (mirror falls on −X).
    const t = 0.25 + (0.5 * i) / dabs + phase
    const center: [number, number, number] = [Math.cos(t) * 0.8, Math.sin(t * 3) * 0.3, Math.sin(t) * 0.8]
    const len = Math.hypot(...center)
    const n: [number, number, number] = [center[0] / len, center[1] / len, center[2] / len]
    const t0 = now()
    const r = s.applyDab(brush, { center: [n[0], n[1], n[2]], normal: n, pressure: 1 }, params(radius))
    ms.push(now() - t0)
    verts.push(r.verts.length)
  }
  s.endStroke()
  return { ms, verts }
}

const stats = (a: number[]) => {
  const sorted = [...a].sort((x, y) => x - y)
  const avg = a.reduce((x, y) => x + y, 0) / a.length
  return { avg: +avg.toFixed(3), p95: +sorted[Math.floor(sorted.length * 0.95)]!.toFixed(3), max: +sorted[sorted.length - 1]!.toFixed(3) }
}

/** Max distance between each vertex and the mirror of its X-partner (initial positions). */
function symmetryError(initial: Float32Array, now: Float32Array): number {
  const key = (x: number, y: number, z: number) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`
  const index = new Map<string, number>()
  for (let v = 0; v < initial.length / 3; v++) index.set(key(initial[v * 3]!, initial[v * 3 + 1]!, initial[v * 3 + 2]!), v)
  let max = 0
  for (let v = 0; v < initial.length / 3; v++) {
    const u = index.get(key(-initial[v * 3]!, initial[v * 3 + 1]!, initial[v * 3 + 2]!))
    if (u === undefined) continue
    max = Math.max(max, Math.abs(now[v * 3]! + now[u * 3]!), Math.abs(now[v * 3 + 1]! - now[u * 3 + 1]!), Math.abs(now[v * 3 + 2]! - now[u * 3 + 2]!))
  }
  return max
}

async function main() {
  const target = Number(process.argv[2] ?? 100000)
  const flags = new Set(process.argv.slice(3))
  const out: Record<string, unknown> = { targetTris: target }

  const { positions, indices } = sphere(target)
  out.tris = indices.length / 3
  out.verts = positions.length / 3

  const rss0 = process.memoryUsage().rss
  let t = now()
  const s = new SculptSession(positions, indices)
  out.buildMs = +(now() - t).toFixed(1)
  out.sessionMB = mb(
    [s.mesh.positions, s.mesh.normals, s.mesh.mask, s.mesh.indices, s.mesh.vtOffsets, s.mesh.vtList, s.mesh.vvOffsets, s.mesh.vvList, s.mesh.sourceToWelded]
      .reduce((a, b) => a + b.byteLength, 0),
  )
  out.rssDeltaMB = mb(process.memoryUsage().rss - rss0)
  out.gridCell = +s.grid.cellSize.toFixed(5)

  s.symmetry.x = true
  const initial = s.mesh.positions.slice()
  for (const [name, radius] of [['small', 0.1], ['large', 0.3]] as const) {
    const draw = stroke(s, drawBrush, radius, 60)
    const smooth = stroke(s, smoothBrush, radius, 60, 0.1)
    out[`draw_${name}`] = { ...stats(draw.ms), vertsPerDab: Math.round(draw.verts.reduce((a, b) => a + b, 0) / draw.verts.length) }
    out[`smooth_${name}`] = { ...stats(smooth.ms), vertsPerDab: Math.round(smooth.verts.reduce((a, b) => a + b, 0) / smooth.verts.length) }
  }
  out.symmetryMaxError = symmetryError(initial, s.mesh.positions)

  // Undo / redo: cost and exact restoration.
  out.undoStrokes = s.undoStack.strokes
  out.undoMB = mb(s.undoStack.usedBytes)
  out.undoMBPerStroke = +(mb(s.undoStack.usedBytes) / s.undoStack.strokes).toFixed(3)
  const before = s.mesh.positions.slice()
  stroke(s, drawBrush, 0.3, 60, 0.3)
  t = now()
  s.undo()
  out.undoMs = +(now() - t).toFixed(2)
  let exact = true
  for (let i = 0; i < before.length; i++) if (before[i] !== s.mesh.positions[i]) { exact = false; break }
  out.undoExact = exact
  t = now()
  s.redo()
  out.redoMs = +(now() - t).toFixed(2)
  let finite = true
  for (let i = 0; i < s.mesh.positions.length; i++) if (!Number.isFinite(s.mesh.positions[i]!)) { finite = false; break }
  out.noNaN = finite
  t = now()
  s.toSourcePositions()
  out.consolidateMs = +(now() - t).toFixed(1)

  if (flags.has('--bvh')) {
    const THREE = await import('three')
    const { MeshBVH } = await import('three-mesh-bvh')
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(s.mesh.positions, 3))
    g.setIndex(new THREE.BufferAttribute(s.mesh.indices, 1))
    t = now()
    const bvh = new MeshBVH(g)
    out.bvhBuildMs = +(now() - t).toFixed(1)
    const sphereShape = new THREE.Sphere(new THREE.Vector3(0.8, 0, 0.6).normalize(), 0.1)
    const box = new THREE.Box3()
    const ms: number[] = []
    const refit: number[] = []
    for (let i = 0; i < 30; i++) {
      const t0 = now()
      const vs = new Set<number>()
      bvh.shapecast({
        intersectsBounds: (b: THREE.Box3) => b.intersectsSphere(sphereShape),
        intersectsTriangle: (tr: THREE.Triangle, triIndex: number) => {
          if (tr.intersectsSphere ? (tr as unknown as { intersectsSphere: (s: THREE.Sphere) => boolean }).intersectsSphere(sphereShape) : sphereShape.intersectsBox(box.setFromPoints([tr.a, tr.b, tr.c]))) {
            for (let k = 0; k < 3; k++) vs.add(g.index!.getX(triIndex * 3 + k))
          }
          return false
        },
      })
      ms.push(now() - t0)
      const t1 = now()
      bvh.refit()
      refit.push(now() - t1)
    }
    out.bvhShapecast = stats(ms)
    out.bvhFullRefit = stats(refit)
  }

  if (flags.has('--decimate')) {
    const { MeshoptSimplifier } = await import('meshoptimizer')
    await MeshoptSimplifier.ready
    const targetIdx = 50000 * 3
    t = now()
    const [res, err] = MeshoptSimplifier.simplify(s.mesh.indices, s.mesh.positions, 3, targetIdx, 0.01)
    out.decimate = { toTris: res.length / 3, ms: +(now() - t).toFixed(1), relError: +err.toExponential(2) }
  }

  console.log(JSON.stringify(out))
}

void main()
