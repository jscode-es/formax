/**
 * Texture painting on a mesh (B8.2), pure TS (no three, no React).
 *
 * A dab is a sphere in object space: every triangle near it is rasterized in UV space
 * and each texel gets its own 3D position (barycentric), so the brush is round on the
 * surface whatever the UV layout, and both sides of a UV seam receive paint.
 *
 * Opacity is per stroke, not per dab: each texel keeps the strongest coverage reached
 * in the current stroke and is blended from its value before the stroke, so overlapping
 * dabs never build up beyond the brush opacity. Undo stores 64×64 tiles (before/after)
 * of the texels a stroke touched, within a memory budget.
 */
import { TriangleBVH } from '../spatial/bvh'
import { sampleTip, type BrushTip } from './brush-tips'
import { sampleFill, type PaintFill } from './paint-fill'

export const TILE = 64

export interface PaintMeshInput {
  positions: Float32Array
  uvs: Float32Array
  indices: Uint32Array
}

export interface DirtyRect {
  x0: number
  y0: number
  /** Exclusive. */
  x1: number
  y1: number
}

export interface DabParams {
  /** Object-space center and radius. */
  center: [number, number, number]
  radius: number
  /** 0–255 RGB. Ignored when erasing. */
  color: [number, number, number]
  /** 0–1, already multiplied by pressure. */
  opacity: number
  /** 0–1: share of the radius at full strength before the falloff. */
  hardness: number
  /** Erase back to the texture as it was when painting started. */
  erase?: boolean
  /** Per-vertex strength 0–1 (e.g. a curvature mask), interpolated over each triangle. */
  mask?: Float32Array
  /**
   * Image tip (B8.4): the dab is the tip laid on the surface, `frame.u` to its right and `frame.v`
   * up (unit vectors in object space, tangent to the surface). Without it the dab is round.
   */
  tip?: BrushTip
  frame?: { u: [number, number, number]; v: [number, number, number] }
  /** Paint a texture (pattern or stamp) instead of `color` (ADR 0036). */
  fill?: PaintFill
}

export interface PaintHit {
  point: [number, number, number]
  normal: [number, number, number]
  uv: [number, number]
  /** Along the ray (ray direction units). */
  distance: number
}

interface StrokeRecord {
  tiles: Map<number, { before: Uint8ClampedArray; after: Uint8ClampedArray }>
  bytes: number
}

const smoothstep = (t: number) => t * t * (3 - 2 * t)

export interface PaintSessionOptions {
  /** Undo memory for this session's strokes. */
  undoBudget?: number
  /**
   * 'opaque' (default): texels are always opaque, paint replaces color (base layer, masks).
   * 'over': a layer with alpha — paint adds coverage, the eraser removes it.
   */
  mode?: 'opaque' | 'over'
  /** Share one BVH / UV coverage between the sessions of a layer stack. */
  bvh?: TriangleBVH
  coverage?: () => Uint8Array
}

/** What the viewport paints on: a single session or a layer stack. */
export interface PaintTarget {
  readonly width: number
  readonly height: number
  /** Texels to show (RGBA, row 0 = v 0). */
  readonly display: Uint8ClampedArray
  raycast(origin: [number, number, number], dir: [number, number, number]): PaintHit | null
  sampleUv(u: number, v: number): [number, number, number]
  beginStroke(): void
  dab(p: DabParams): DirtyRect | null
  endStroke(): boolean | void
  fill(color: [number, number, number], opacity?: number, pattern?: PaintFill): DirtyRect | null
}

export class PaintSession implements PaintTarget {
  readonly width: number
  readonly height: number
  /** Current RGBA texels (row 0 = v 0, glTF convention). */
  readonly data: Uint8ClampedArray
  private readonly original: Uint8ClampedArray
  private readonly mesh: PaintMeshInput
  private readonly bvh: TriangleBVH
  private readonly strokeAlpha: Uint8Array
  private strokeTiles: Map<number, Uint8ClampedArray> | null = null
  private undoStack: StrokeRecord[] = []
  private redoStack: StrokeRecord[] = []
  private undoBytes = 0
  private coverage: Uint8Array | null = null
  private readonly tris: number[] = []
  private readonly undoBudget: number
  readonly mode: 'opaque' | 'over'
  private readonly sharedCoverage: (() => Uint8Array) | null
  /** True once anything was painted since the session started (or since markSaved). */
  changed = false
  /** Scratch RGBA for texture fills. */
  private readonly fillColor: number[] = [0, 0, 0, 0]

  /** Unit normal of the triangle with vertex offsets a, b, c (×3) in the positions. */
  private faceNormal(a: number, b: number, c: number): [number, number, number] {
    const p = this.mesh.positions
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    return [nx / l, ny / l, nz / l]
  }

  constructor(
    mesh: PaintMeshInput,
    width: number,
    height: number,
    initial: Uint8ClampedArray,
    options: PaintSessionOptions | number = {},
  ) {
    const o: PaintSessionOptions = typeof options === 'number' ? { undoBudget: options } : options
    this.undoBudget = o.undoBudget ?? 256 * 1024 * 1024
    this.mode = o.mode ?? 'opaque'
    this.sharedCoverage = o.coverage ?? null
    if (initial.length !== width * height * 4) throw new Error('paint: texture size mismatch')
    this.mesh = mesh
    this.width = width
    this.height = height
    this.data = initial.slice()
    this.original = initial.slice()
    this.strokeAlpha = new Uint8Array(width * height)
    this.bvh = o.bvh ?? new TriangleBVH(mesh.positions, mesh.indices)
  }

  get display(): Uint8ClampedArray {
    return this.data
  }

  /** The BVH, to share with other sessions on the same mesh. */
  get sharedBvh(): TriangleBVH {
    return this.bvh
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  /** Strokes that can be undone (a layer stack uses it to keep one global order). */
  get undoDepth(): number {
    return this.undoStack.length
  }

  clearRedo(): void {
    this.redoStack = []
  }

  beginStroke(): void {
    if (this.strokeTiles) this.endStroke()
    this.strokeTiles = new Map()
    this.strokeAlpha.fill(0)
  }

  private tilesX(): number {
    return Math.ceil(this.width / TILE)
  }

  /** Copies a tile's texels (clamped at the texture border). */
  private readTile(tile: number): Uint8ClampedArray {
    const tx = tile % this.tilesX(), ty = Math.floor(tile / this.tilesX())
    const out = new Uint8ClampedArray(TILE * TILE * 4)
    for (let y = 0; y < TILE; y++) {
      const py = ty * TILE + y
      if (py >= this.height) break
      const x0 = tx * TILE, x1 = Math.min(this.width, x0 + TILE)
      out.set(this.data.subarray((py * this.width + x0) * 4, (py * this.width + x1) * 4), y * TILE * 4)
    }
    return out
  }

  private writeTile(tile: number, src: Uint8ClampedArray): void {
    const tx = tile % this.tilesX(), ty = Math.floor(tile / this.tilesX())
    for (let y = 0; y < TILE; y++) {
      const py = ty * TILE + y
      if (py >= this.height) break
      const x0 = tx * TILE, x1 = Math.min(this.width, x0 + TILE)
      this.data.set(src.subarray(y * TILE * 4, y * TILE * 4 + (x1 - x0) * 4), (py * this.width + x0) * 4)
    }
  }

  private tileRect(tiles: Iterable<number>): DirtyRect | null {
    let r: DirtyRect | null = null
    const n = this.tilesX()
    for (const t of tiles) {
      const x0 = (t % n) * TILE, y0 = Math.floor(t / n) * TILE
      const x1 = Math.min(this.width, x0 + TILE), y1 = Math.min(this.height, y0 + TILE)
      r = r ? { x0: Math.min(r.x0, x0), y0: Math.min(r.y0, y0), x1: Math.max(r.x1, x1), y1: Math.max(r.y1, y1) } : { x0, y0, x1, y1 }
    }
    return r
  }

  /** Value of texel `i` before the current stroke (from its tile snapshot, or current data). */
  private beforeValue(i: number, c: number): number {
    const x = i % this.width, y = (i / this.width) | 0
    const tile = Math.floor(y / TILE) * this.tilesX() + Math.floor(x / TILE)
    const snap = this.strokeTiles?.get(tile)
    return snap ? snap[((y % TILE) * TILE + (x % TILE)) * 4 + c]! : this.data[i * 4 + c]!
  }

  private touch(x: number, y: number): void {
    const tile = Math.floor(y / TILE) * this.tilesX() + Math.floor(x / TILE)
    if (this.strokeTiles && !this.strokeTiles.has(tile)) this.strokeTiles.set(tile, this.readTile(tile))
  }

  /**
   * Rasterizes triangle `t` in texel space and calls `visit(index, b0, b1, b2)` for every
   * covered texel (conservatively: texels whose center is within ~0.75 px of the triangle,
   * so edges along UV seams leave no gaps). Barycentrics are clamped to the triangle.
   */
  private rasterTri(t: number, visit: (i: number, x: number, y: number, b0: number, b1: number, b2: number) => void): void {
    const { uvs, indices } = this.mesh
    const W = this.width, H = this.height
    const a = indices[t * 3]!, b = indices[t * 3 + 1]!, c = indices[t * 3 + 2]!
    const ax = uvs[a * 2]! * W, ay = uvs[a * 2 + 1]! * H
    const bx = uvs[b * 2]! * W, by = uvs[b * 2 + 1]! * H
    const cx = uvs[c * 2]! * W, cy = uvs[c * 2 + 1]! * H
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    if (Math.abs(area) < 1e-12) return
    const inv = 1 / area
    // Barycentric tolerance per edge, equivalent to 0.75 texel from that edge.
    const lenA = Math.hypot(cx - bx, cy - by), lenB = Math.hypot(ax - cx, ay - cy), lenC = Math.hypot(bx - ax, by - ay)
    const tolA = (0.75 * lenA) / Math.abs(area), tolB = (0.75 * lenB) / Math.abs(area), tolC = (0.75 * lenC) / Math.abs(area)
    const minX = Math.floor(Math.min(ax, bx, cx) - 1), maxX = Math.ceil(Math.max(ax, bx, cx) + 1)
    const minY = Math.floor(Math.min(ay, by, cy) - 1), maxY = Math.ceil(Math.max(ay, by, cy) + 1)
    // Guard against huge UV ranges (tiling far outside 0–1).
    if ((maxX - minX) * (maxY - minY) > 4 * W * H) return
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5
        let w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) * inv
        let w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) * inv
        let w2 = 1 - w0 - w1
        if (w0 < -tolA || w1 < -tolB || w2 < -tolC) continue
        if (w0 < 0 || w1 < 0 || w2 < 0) {
          w0 = Math.max(0, w0)
          w1 = Math.max(0, w1)
          w2 = Math.max(0, w2)
          const s = w0 + w1 + w2
          w0 /= s
          w1 /= s
          w2 /= s
        }
        // UVs outside 0–1 wrap (RepeatWrapping in the viewer).
        const wx = ((x % W) + W) % W, wy = ((y % H) + H) % H
        visit(wy * W + wx, wx, wy, w0, w1, w2)
      }
    }
  }

  /** One brush dab. Returns the texels changed (null if none). */
  dab(p: DabParams): DirtyRect | null {
    if (!this.strokeTiles) this.beginStroke()
    const { positions, indices } = this.mesh
    const [hx, hy, hz] = p.center
    const r = Math.max(1e-9, p.radius)
    const hard = Math.min(0.999, Math.max(0, p.hardness))
    const opacity = Math.min(1, Math.max(0, p.opacity))
    let rect: DirtyRect | null = null
    const tris = this.bvh.trianglesNearSphere(hx, hy, hz, p.tip && p.frame ? r * 1.42 : r, this.tris)
    const mask = p.mask && p.mask.length * 3 === positions.length ? p.mask : null
    const tip = p.tip ?? null
    const frame = p.frame ?? null
    const fill = p.fill ?? null
    for (const t of tris) {
      const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3
      const ma = mask ? mask[a / 3]! : 1, mb = mask ? mask[b / 3]! : 1, mc = mask ? mask[c / 3]! : 1
      if (mask && ma <= 0 && mb <= 0 && mc <= 0) continue
      const n = fill ? this.faceNormal(a, b, c) : null
      this.rasterTri(t, (i, x, y, w0, w1, w2) => {
        const px = w0 * positions[a]! + w1 * positions[b]! + w2 * positions[c]!
        const py = w0 * positions[a + 1]! + w1 * positions[b + 1]! + w2 * positions[c + 1]!
        const pz = w0 * positions[a + 2]! + w1 * positions[b + 2]! + w2 * positions[c + 2]!
        const d = Math.hypot(px - hx, py - hy, pz - hz) / r
        let shape: number
        if (tip && frame) {
          // Square stamp: corners reach √2 of the radius.
          if (d >= 1.42) return
          const dx = px - hx, dy = py - hy, dz = pz - hz
          const tu = (dx * frame.u[0] + dy * frame.u[1] + dz * frame.u[2]) / r
          const tv = (dx * frame.v[0] + dy * frame.v[1] + dz * frame.v[2]) / r
          shape = sampleTip(tip, (tu + 1) / 2, (tv + 1) / 2)
          if (shape <= 0) return
        } else {
          if (d >= 1) return
          shape = d <= hard ? 1 : 1 - smoothstep((d - hard) / (1 - hard))
        }
        let f = shape * (mask ? w0 * ma + w1 * mb + w2 * mc : 1)
        let color: readonly number[] = p.color
        if (fill && !p.erase) {
          sampleFill(fill, [px, py, pz], n!, [(x + 0.5) / this.width, (y + 0.5) / this.height], this.fillColor)
          f *= this.fillColor[3]! / 255
          if (f <= 0) return
          color = this.fillColor
        }
        const alpha = Math.round(opacity * f * 255)
        if (alpha <= this.strokeAlpha[i]!) return
        this.touch(x, y)
        this.strokeAlpha[i] = alpha
        this.blend(i, alpha / 255, color, !!p.erase)
        rect = rect ? { x0: Math.min(rect.x0, x), y0: Math.min(rect.y0, y), x1: Math.max(rect.x1, x + 1), y1: Math.max(rect.y1, y + 1) } : { x0: x, y0: y, x1: x + 1, y1: y + 1 }
      })
    }
    if (rect) this.changed = true
    return rect
  }

  /** Writes texel `i` from its pre-stroke value with coverage `k`. */
  private blend(i: number, k: number, color: readonly number[], erase: boolean): void {
    const d = this.data
    if (this.mode === 'opaque') {
      for (let ch = 0; ch < 3; ch++) {
        const before = this.beforeValue(i, ch)
        const target = erase ? this.original[i * 4 + ch]! : color[ch]!
        d[i * 4 + ch] = before + (target - before) * k
      }
      d[i * 4 + 3] = 255
      return
    }
    // Layer with alpha ("over"): paint adds coverage, erasing removes it.
    const a0 = this.beforeValue(i, 3) / 255
    if (erase) {
      d[i * 4 + 3] = a0 * (1 - k) * 255
      return
    }
    const a = k + a0 * (1 - k)
    for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = a > 0 ? (color[ch]! * k + this.beforeValue(i, ch) * a0 * (1 - k)) / a : 0
    d[i * 4 + 3] = a * 255
  }

  /** Closes the stroke and records it for undo; true when something was recorded. */
  endStroke(): boolean {
    const tiles = this.strokeTiles
    this.strokeTiles = null
    if (!tiles || !tiles.size) return false
    const rec: StrokeRecord = { tiles: new Map(), bytes: 0 }
    for (const [t, before] of tiles) {
      rec.tiles.set(t, { before, after: this.readTile(t) })
      rec.bytes += before.byteLength * 2
    }
    this.undoStack.push(rec)
    this.undoBytes += rec.bytes
    this.redoStack = []
    while (this.undoBytes > this.undoBudget && this.undoStack.length > 1) this.undoBytes -= this.undoStack.shift()!.bytes
    return true
  }

  undo(): DirtyRect | null {
    if (this.strokeTiles) this.endStroke()
    const rec = this.undoStack.pop()
    if (!rec) return null
    this.undoBytes -= rec.bytes
    for (const [t, { before }] of rec.tiles) this.writeTile(t, before)
    this.redoStack.push(rec)
    this.changed = true
    return this.tileRect(rec.tiles.keys())
  }

  redo(): DirtyRect | null {
    const rec = this.redoStack.pop()
    if (!rec) return null
    for (const [t, { after }] of rec.tiles) this.writeTile(t, after)
    this.undoStack.push(rec)
    this.undoBytes += rec.bytes
    this.changed = true
    return this.tileRect(rec.tiles.keys())
  }

  /** Texels covered by the mesh's UV layout (computed once). */
  coverageMask(): Uint8Array {
    if (this.coverage) return this.coverage
    if (this.sharedCoverage) return (this.coverage = this.sharedCoverage())
    const mask = new Uint8Array(this.width * this.height)
    const tris = this.mesh.indices.length / 3
    for (let t = 0; t < tris; t++) this.rasterTri(t, (i) => (mask[i] = 1))
    this.coverage = mask
    return mask
  }

  /** Fills every texel the mesh uses with a color (one undo step). */
  fill(color: [number, number, number], opacity = 1, pattern?: PaintFill): DirtyRect | null {
    this.beginStroke()
    const k = Math.min(1, Math.max(0, opacity))
    if (pattern) {
      // Every texel takes the pattern at its own 3D point: rasterize every triangle once.
      const { positions, indices } = this.mesh
      const seen = new Uint8Array(this.width * this.height)
      let painted = false
      for (let t = 0; t < indices.length / 3; t++) {
        const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3
        const n = this.faceNormal(a, b, c)
        this.rasterTri(t, (i, x, y, w0, w1, w2) => {
          if (seen[i]) return
          seen[i] = 1
          const P: [number, number, number] = [0, 1, 2].map((q) => w0 * positions[a + q]! + w1 * positions[b + q]! + w2 * positions[c + q]!) as [number, number, number]
          sampleFill(pattern, P, n, [(x + 0.5) / this.width, (y + 0.5) / this.height], this.fillColor)
          const f = k * (this.fillColor[3]! / 255)
          if (f <= 0) return
          this.touch(x, y)
          this.blend(i, f, this.fillColor, false)
          painted = true
        })
      }
      this.endStroke()
      if (!painted) return null
      this.changed = true
      return { x0: 0, y0: 0, x1: this.width, y1: this.height }
    }
    const mask = this.coverageMask()
    let any = false
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue
      const x = i % this.width, y = (i / this.width) | 0
      this.touch(x, y)
      this.blend(i, k, color, false)
      any = true
    }
    this.endStroke()
    if (!any) return null
    this.changed = true
    return { x0: 0, y0: 0, x1: this.width, y1: this.height }
  }

  /**
   * Closest surface hit of an object-space ray (the brush cursor), with the UV there.
   * Uses the session's BVH, so it stays fast on dense meshes.
   */
  raycast(origin: [number, number, number], dir: [number, number, number]): PaintHit | null {
    const h = this.bvh.raycast(origin[0], origin[1], origin[2], dir[0], dir[1], dir[2], 0, Infinity)
    if (!h) return null
    const { positions, uvs, indices } = this.mesh
    const a = indices[h.tri * 3]!, b = indices[h.tri * 3 + 1]!, c = indices[h.tri * 3 + 2]!
    const w0 = 1 - h.u - h.v
    const point: [number, number, number] = [0, 1, 2].map((k) => w0 * positions[a * 3 + k]! + h.u * positions[b * 3 + k]! + h.v * positions[c * 3 + k]!) as [number, number, number]
    // Face normal (orientation follows the winding).
    const e1 = [0, 1, 2].map((k) => positions[b * 3 + k]! - positions[a * 3 + k]!)
    const e2 = [0, 1, 2].map((k) => positions[c * 3 + k]! - positions[a * 3 + k]!)
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!]
    const len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1
    return {
      point,
      normal: [n[0]! / len, n[1]! / len, n[2]! / len],
      uv: [w0 * uvs[a * 2]! + h.u * uvs[b * 2]! + h.v * uvs[c * 2]!, w0 * uvs[a * 2 + 1]! + h.u * uvs[b * 2 + 1]! + h.v * uvs[c * 2 + 1]!],
      distance: h.t,
    }
  }

  /** Color at a UV coordinate (eyedropper). */
  sampleUv(u: number, v: number): [number, number, number] {
    const x = ((Math.floor(u * this.width) % this.width) + this.width) % this.width
    const y = ((Math.floor(v * this.height) % this.height) + this.height) % this.height
    const i = (y * this.width + x) * 4
    return [this.data[i]!, this.data[i + 1]!, this.data[i + 2]!]
  }

  /**
   * Final texels for the document: a copy where the colors near UV island borders are
   * grown outwards by `padding` texels, so texture filtering never pulls in the background.
   */
  exportRgba(padding = 4): Uint8ClampedArray {
    const out = this.data.slice()
    if (padding > 0) growBorders(out, this.coverageMask(), this.width, this.height, padding)
    return out
  }
}

/**
 * Grows covered texels into their uncovered neighbours, `passes` texels deep. Unlike
 * baking's dilate, texels further away are left as they are (another object may use
 * them in a shared texture).
 */
export function growBorders(rgba: Uint8ClampedArray, mask: Uint8Array, w: number, h: number, passes: number): void {
  let filled = mask.slice()
  for (let pass = 0; pass < passes; pass++) {
    const next = filled.slice()
    let grew = false
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (filled[i]) continue
        let r = 0, g = 0, b = 0, a = 0, n = 0
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy
          if (yy < 0 || yy >= h) continue
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx
            if (xx < 0 || xx >= w) continue
            const j = yy * w + xx
            if (!filled[j]) continue
            r += rgba[j * 4]!
            g += rgba[j * 4 + 1]!
            b += rgba[j * 4 + 2]!
            a += rgba[j * 4 + 3]!
            n++
          }
        }
        if (!n) continue
        rgba[i * 4] = r / n
        rgba[i * 4 + 1] = g / n
        rgba[i * 4 + 2] = b / n
        rgba[i * 4 + 3] = a / n
        next[i] = 1
        grew = true
      }
    }
    filled = next
    if (!grew) break
  }
}
