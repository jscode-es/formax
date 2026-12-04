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
  /** View direction in mesh space: vertices facing away from it are skipped (front faces only). */
  viewDir?: [number, number, number]
  /** Paint brush: linear RGB 0–1. */
  color?: [number, number, number]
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
  /**
   * position (default): ctx.out holds xyz displacements.
   * mask: ctx.out[i * 3] holds the mask change (the mask itself does not attenuate it).
   * grab: handled by the session (beginGrab / updateGrab); displace is not called.
   * color: ctx.out[i * 3] holds how much of params.color the vertex takes (0–1).
   */
  target?: 'position' | 'mask' | 'grab' | 'color'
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

/** Weighted average position of the area under the dab. */
function areaCenter(ctx: DabContext): [number, number, number] {
  const p = ctx.mesh.positions
  let x = 0
  let y = 0
  let z = 0
  let total = 0
  for (let i = 0; i < ctx.count; i++) {
    const v = ctx.verts[i]! * 3
    const w = ctx.weights[i]!
    x += p[v]! * w
    y += p[v + 1]! * w
    z += p[v + 2]! * w
    total += w
  }
  return total > 1e-12 ? [x / total, y / total, z / total] : ctx.dab.center
}

/** Moves vertices towards a plane (n, c + n·offset). `side`: 1 = only those below it, 0 = both sides. */
function towardsPlane(ctx: DabContext, offset: number, side: 0 | 1): void {
  const [nx, ny, nz] = areaNormal(ctx)
  const [cx, cy, cz] = areaCenter(ctx)
  const p = ctx.mesh.positions
  for (let i = 0; i < ctx.count; i++) {
    const v = ctx.verts[i]! * 3
    const d = (p[v]! - cx) * nx + (p[v + 1]! - cy) * ny + (p[v + 2]! - cz) * nz - offset
    if (side === 1 && (offset >= 0 ? d >= 0 : d <= 0)) continue
    const w = -d * Math.min(1, ctx.weights[i]!)
    ctx.out[i * 3] = nx * w
    ctx.out[i * 3 + 1] = ny * w
    ctx.out[i * 3 + 2] = nz * w
  }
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

/** Builds up material towards a plane slightly above the surface (flat-topped, like clay strips). */
export const clayBrush: Brush = {
  id: 'clay',
  displace(ctx) {
    const offset = ctx.params.radius * DAB_SCALE * 0.6 * ctx.params.strength * (ctx.params.invert ? -1 : 1)
    towardsPlane(ctx, offset, 1)
  },
}

/** Pulls the area onto its average plane. */
export const flattenBrush: Brush = {
  id: 'flatten',
  displace(ctx) {
    towardsPlane(ctx, 0, 0)
  },
}

/** Pulls vertices towards the dab centre along the surface (sharpens creases). */
export const pinchBrush: Brush = {
  id: 'pinch',
  displace(ctx) {
    const [nx, ny, nz] = areaNormal(ctx)
    const [cx, cy, cz] = ctx.dab.center
    const p = ctx.mesh.positions
    const k = 0.3 * (ctx.params.invert ? -1 : 1)
    for (let i = 0; i < ctx.count; i++) {
      const v = ctx.verts[i]! * 3
      let x = cx - p[v]!
      let y = cy - p[v + 1]!
      let z = cz - p[v + 2]!
      const d = x * nx + y * ny + z * nz
      x -= nx * d
      y -= ny * d
      z -= nz * d
      const w = ctx.weights[i]! * k
      ctx.out[i * 3] = x * w
      ctx.out[i * 3 + 1] = y * w
      ctx.out[i * 3 + 2] = z * w
    }
  },
}

/** Paints the protection mask (Ctrl erases). */
export const maskBrush: Brush = {
  id: 'mask',
  target: 'mask',
  displace(ctx) {
    const sign = ctx.params.invert ? -1 : 1
    for (let i = 0; i < ctx.count; i++) ctx.out[i * 3] = ctx.weights[i]! * sign
  },
}

/** Paints vertex colours (B9.5). Ctrl paints white back. */
export const paintBrush: Brush = {
  id: 'paint',
  target: 'color',
  displace(ctx) {
    for (let i = 0; i < ctx.count; i++) ctx.out[i * 3] = Math.min(1, ctx.weights[i]!)
  },
}

/** Moves the area under the brush with the pointer (selection frozen when the stroke starts). */
export const grabBrush: Brush = {
  id: 'grab',
  target: 'grab',
  displace() {},
}

export const BUILTIN_BRUSHES: Brush[] = [drawBrush, clayBrush, smoothBrush, flattenBrush, pinchBrush, inflateBrush, grabBrush, maskBrush, paintBrush]

export const brushById = (id: string): Brush | undefined => BUILTIN_BRUSHES.find((b) => b.id === id)
