/**
 * Brush contracts (ADR 0009). A brush only computes displacements for the vertices under the
 * dab; the session applies them, so mirrored dabs read the same state and stay exactly symmetric.
 */
import type { SculptMesh } from './sculpt-mesh'

export interface BrushParams {
  /** World units. */
  radius: number
  /** 0..1 */
  strength: number
  /** 0 = soft edge, 1 = hard edge. */
  hardness: number
  /** Push inwards instead of outwards. */
  invert: boolean
  /** Respect the protection mask. */
  useMask: boolean
}

export interface Dab {
  center: [number, number, number]
  /** Surface normal at the centre (unit). */
  normal: [number, number, number]
  /** Tablet pressure 0..1 (1 with a mouse). */
  pressure: number
}

export interface DabContext {
  mesh: SculptMesh
  dab: Dab
  params: BrushParams
  /** Vertices under the dab and their combined weight (falloff × strength × pressure × mask). */
  verts: Uint32Array
  weights: Float32Array
  count: number
  /** Write xyz displacement per vertex (index i ↔ verts[i]). */
  out: Float32Array
}

export interface Brush {
  id: string
  /** Fills ctx.out; must only read the mesh. */
  displace(ctx: DabContext): void
}

/** Smooth falloff: 1 at the centre, 0 at the edge; hardness keeps the plateau wider. */
export function falloff(t: number, hardness: number): number {
  if (t >= 1) return 0
  const h = Math.min(Math.max(hardness, 0), 0.99)
  if (t <= h) return 1
  const x = 1 - (t - h) / (1 - h)
  return x * x * (3 - 2 * x)
}

/** Weighted average normal of the area under the dab. */
function areaNormal(ctx: DabContext): [number, number, number] {
  const n = ctx.mesh.normals
  let x = 0
  let y = 0
  let z = 0
  for (let i = 0; i < ctx.count; i++) {
    const v = ctx.verts[i]! * 3
    const w = ctx.weights[i]!
    x += n[v]! * w
    y += n[v + 1]! * w
    z += n[v + 2]! * w
  }
  const len = Math.hypot(x, y, z)
  return len > 1e-12 ? [x / len, y / len, z / len] : ctx.dab.normal
}

/** Fraction of the radius a full-strength dab moves the surface. */
const DAB_SCALE = 0.1

export const drawBrush: Brush = {
  id: 'draw',
  displace(ctx) {
    const [nx, ny, nz] = areaNormal(ctx)
    const k = ctx.params.radius * DAB_SCALE * (ctx.params.invert ? -1 : 1)
    for (let i = 0; i < ctx.count; i++) {
      const w = ctx.weights[i]! * k
      ctx.out[i * 3] = nx * w
      ctx.out[i * 3 + 1] = ny * w
      ctx.out[i * 3 + 2] = nz * w
    }
  },
}

export const inflateBrush: Brush = {
  id: 'inflate',
  displace(ctx) {
    const n = ctx.mesh.normals
    const k = ctx.params.radius * DAB_SCALE * (ctx.params.invert ? -1 : 1)
    for (let i = 0; i < ctx.count; i++) {
      const v = ctx.verts[i]! * 3
      const w = ctx.weights[i]! * k
      ctx.out[i * 3] = n[v]! * w
      ctx.out[i * 3 + 1] = n[v + 1]! * w
      ctx.out[i * 3 + 2] = n[v + 2]! * w
    }
  },
}

/** Laplacian smoothing (Jacobi: reads the unmodified state). */
export const smoothBrush: Brush = {
  id: 'smooth',
  displace(ctx) {
    const { positions: p, vvOffsets, vvList } = ctx.mesh
    for (let i = 0; i < ctx.count; i++) {
      const v = ctx.verts[i]!
      const a = vvOffsets[v]!
      const b = vvOffsets[v + 1]!
      if (b === a) continue
      let x = 0
      let y = 0
      let z = 0
      for (let j = a; j < b; j++) {
        const u = vvList[j]! * 3
        x += p[u]!
        y += p[u + 1]!
        z += p[u + 2]!
      }
      const inv = 1 / (b - a)
      const w = Math.min(1, ctx.weights[i]!)
      ctx.out[i * 3] = (x * inv - p[v * 3]!) * w
      ctx.out[i * 3 + 1] = (y * inv - p[v * 3 + 1]!) * w
      ctx.out[i * 3 + 2] = (z * inv - p[v * 3 + 2]!) * w
    }
  },
}

export const BUILTIN_BRUSHES: Brush[] = [drawBrush, inflateBrush, smoothBrush]
