import { describe, expect, it } from 'vitest'
import { createSphere } from '@/geometry/primitives'
import { carveBrush, clayBuildupBrush, creaseBrush, drawBrush, falloff, fillBrush, maskBrush, paintBrush, polishBrush, scrapeBrush, smoothBrush, type BrushParams } from '@/geometry/sculpt/brush'
import { proceduralAlpha, sampleAlpha } from '@/geometry/sculpt/alpha'
import { SculptSession } from '@/geometry/sculpt/session'

/** UV sphere with single poles and diagonals mirrored across X = 0 (exactly symmetric topology). */
function symmetricSphere(h = 24, w = 48): { positions: Float32Array; indices: Uint32Array } {
  const positions: number[] = [0, 1, 0]
  for (let i = 1; i < h; i++) {
    const theta = (Math.PI * i) / h
    for (let j = 0; j < w; j++) {
      const phi = (2 * Math.PI * j) / w
      positions.push(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi))
    }
  }
  positions.push(0, -1, 0)
  const south = positions.length / 3 - 1
  const ring = (i: number, j: number) => 1 + (i - 1) * w + (j % w)
  const tris: number[] = []
  for (let j = 0; j < w; j++) tris.push(0, ring(1, j + 1), ring(1, j))
  for (let i = 1; i < h - 1; i++) {
    for (let j = 0; j < w; j++) {
      const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j), d = ring(i + 1, j + 1)
      if (j < w / 4 || j >= (3 * w) / 4) tris.push(a, b, c, b, d, c)
      else tris.push(a, b, d, a, d, c)
    }
  }
  for (let j = 0; j < w; j++) tris.push(south, ring(h - 1, j), ring(h - 1, j + 1))
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(tris) }
}

const params = (radius: number, extra: Partial<BrushParams> = {}): BrushParams => ({ radius, strength: 0.8, hardness: 0.2, invert: false, useMask: true, ...extra })

function dabAt(s: SculptSession, x: number, y: number, z: number, radius: number, brush = drawBrush, extra: Partial<BrushParams> = {}) {
  const len = Math.hypot(x, y, z)
  const n: [number, number, number] = [x / len, y / len, z / len]
  return s.applyDab(brush, { center: n, normal: n, pressure: 1 }, params(radius, extra))
}

describe('sculpt session', () => {
  it('welds seam vertices and writes them back to the original layout', () => {
    const m = createSphere(0.5, 16, 8)
    const s = new SculptSession(m.positions, m.indices)
    expect(s.mesh.vertexCount).toBeLessThan(m.positions.length / 3)
    expect(Array.from(s.toSourcePositions())).toEqual(Array.from(m.positions))
  })

  it('draw moves vertices outwards and keeps the result finite', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    s.beginStroke()
    const r = dabAt(s, 0.6, 0.3, 0.7, 0.4)
    s.endStroke()
    expect(r.verts.length).toBeGreaterThan(0)
    const v = r.verts[0]!
    expect(Math.hypot(s.mesh.positions[v * 3]!, s.mesh.positions[v * 3 + 1]!, s.mesh.positions[v * 3 + 2]!)).toBeGreaterThan(0.999)
    expect(s.mesh.positions.every(Number.isFinite)).toBe(true)
  })

  it('mirrored dabs are exactly symmetric', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    s.symmetry.x = true
    const initial = s.mesh.positions.slice()
    s.beginStroke()
    for (let i = 0; i < 10; i++) {
      dabAt(s, 0.5 + i * 0.02, 0.2, 0.8, 0.35)
      dabAt(s, 0.5, 0.2 - i * 0.02, 0.8, 0.35, smoothBrush)
    }
    s.endStroke()
    const key = (x: number, y: number, z: number) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`
    const index = new Map<string, number>()
    for (let v = 0; v < s.mesh.vertexCount; v++) index.set(key(initial[v * 3]!, initial[v * 3 + 1]!, initial[v * 3 + 2]!), v)
    let max = 0
    for (let v = 0; v < s.mesh.vertexCount; v++) {
      const u = index.get(key(-initial[v * 3]!, initial[v * 3 + 1]!, initial[v * 3 + 2]!))!
      const p = s.mesh.positions
      max = Math.max(max, Math.abs(p[v * 3]! + p[u * 3]!), Math.abs(p[v * 3 + 1]! - p[u * 3 + 1]!), Math.abs(p[v * 3 + 2]! - p[u * 3 + 2]!))
    }
    expect(max).toBeLessThan(1e-6)
  })

  it('undo restores bit for bit and redo reapplies', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    const before = s.mesh.positions.slice()
    s.beginStroke()
    for (let i = 0; i < 5; i++) dabAt(s, 0.3, 0.5 + i * 0.05, 0.8, 0.3)
    s.endStroke()
    const after = s.mesh.positions.slice()
    expect(s.undo()).not.toBeNull()
    expect(Array.from(s.mesh.positions)).toEqual(Array.from(before))
    s.redo()
    expect(Array.from(s.mesh.positions)).toEqual(Array.from(after))
    expect(s.undoStack.usedBytes).toBeGreaterThan(0)
  })

  it('respects the protection mask', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    s.mesh.mask.fill(1)
    const before = s.mesh.positions.slice()
    s.beginStroke()
    dabAt(s, 0.6, 0.3, 0.7, 0.5)
    s.endStroke()
    expect(Array.from(s.mesh.positions)).toEqual(Array.from(before))
  })

  it('smooth pulls a spike back towards its neighbours', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    const v = 1 + 11 * 48 + 5
    const p = s.mesh.positions
    const len = () => Math.hypot(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!)
    for (let a = 0; a < 3; a++) p[v * 3 + a] = p[v * 3 + a]! * 1.3
    s.grid.update(p, Uint32Array.of(v))
    const spiked = len()
    s.beginStroke()
    // Centre on the spike itself (dabAt would project it back onto the sphere).
    const c: [number, number, number] = [p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!]
    s.applyDab(smoothBrush, { center: c, normal: [c[0] / spiked, c[1] / spiked, c[2] / spiked], pressure: 1 }, params(0.35, { strength: 1, hardness: 0.9 }))
    s.endStroke()
    expect(len()).toBeLessThan(spiked)
  })

  it('a brush covering the whole mesh reaches every vertex (buffers grow)', () => {
    const { positions, indices } = symmetricSphere(60, 120)
    const s = new SculptSession(positions, indices)
    s.beginStroke()
    const r = dabAt(s, 1, 0, 0, 3)
    s.endStroke()
    expect(r.verts.length).toBe(s.mesh.vertexCount)
  })
})

describe('falloff', () => {
  it('is 1 at the centre, 0 at the edge and decreasing', () => {
    expect(falloff(0, 0.2)).toBe(1)
    expect(falloff(1, 0.2)).toBe(0)
    let last = 1
    for (let t = 0; t <= 1; t += 0.05) {
      const f = falloff(t, 0.2)
      expect(f).toBeLessThanOrEqual(last)
      last = f
    }
  })
})

describe('grab and mask', () => {
  it('grab moves the frozen area by the pointer offset and undoes exactly', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    const before = s.mesh.positions.slice()
    s.beginStroke()
    s.beginGrab({ center: [0, 0, 1], normal: [0, 0, 1], pressure: 1 }, params(0.3))
    const r1 = s.updateGrab([0, 0, 0.2])
    s.updateGrab([0, 0, 0.5])
    s.endStroke()
    expect(r1.verts.length).toBeGreaterThan(0)
    // The vertex nearest the centre moves (almost) the full offset; it is not cumulative.
    let near = 0
    let best = Infinity
    for (let v = 0; v < s.mesh.vertexCount; v++) {
      const d = Math.hypot(before[v * 3]!, before[v * 3 + 1]!, before[v * 3 + 2]! - 1)
      if (d < best) {
        best = d
        near = v
      }
    }
    const moved = s.mesh.positions[near * 3 + 2]! - before[near * 3 + 2]!
    expect(moved).toBeGreaterThan(0.3)
    expect(moved).toBeLessThan(0.51)
    s.undo()
    expect(Array.from(s.mesh.positions)).toEqual(Array.from(before))
  })

  it('mask brush paints the mask and protects the surface from other brushes', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    s.beginStroke()
    const r = s.applyDab(maskBrush, { center: [0, 0, 1], normal: [0, 0, 1], pressure: 1 }, params(0.4, { strength: 1, hardness: 0.95 }))
    s.endStroke()
    expect(r.mask).toBe(true)
    const v = r.verts[0]!
    expect(s.mesh.mask[v]).toBeGreaterThan(0)
    s.editMask('invert')
    s.editMask('invert')
    expect(s.mesh.mask[v]).toBeGreaterThan(0)
    s.undo()
    s.undo()
    s.undo()
    expect(s.mesh.mask.every((m) => m === 0)).toBe(true)
  })
})

describe('vertex painting', () => {
  it('paints colours under the brush, mirrored, undoable, and writes them back to the source layout', () => {
    const { positions, indices } = symmetricSphere()
    const s = new SculptSession(positions, indices)
    expect(s.toSourceColors()).toBeNull() // never painted: no colours written
    s.symmetry = { x: true, y: false, z: false }
    s.undoStack.beginStroke()
    const r = dabAt(s, 1, 0, 0, 0.3, paintBrush, { color: [1, 0, 0], hardness: 0.9, strength: 1 })
    s.undoStack.endStroke()
    expect(r.color).toBe(true)
    // Nearest vertex to +X and to −X (mirror) turned red; the top stays white.
    const nearest = (x: number) => {
      let best = 0
      for (let v = 0; v < s.mesh.vertexCount; v++) if (Math.abs(s.mesh.positions[v * 3]! - x) + Math.abs(s.mesh.positions[v * 3 + 1]!) < Math.abs(s.mesh.positions[best * 3]! - x) + Math.abs(s.mesh.positions[best * 3 + 1]!)) best = v
      return best
    }
    for (const v of [nearest(1), nearest(-1)]) {
      expect(s.mesh.colors[v * 3]).toBeCloseTo(1)
      expect(s.mesh.colors[v * 3 + 1]).toBeLessThan(0.2)
    }
    expect(s.mesh.colors[1]).toBe(1) // vertex 0 is the north pole
    const out = s.toSourceColors()!
    expect(out.length).toBe(positions.length)
    // Positions untouched by the paint brush.
    expect(Array.from(s.toSourcePositions())).toEqual(Array.from(positions))
    s.undo()
    expect(s.mesh.colors[nearest(1) * 3 + 1]).toBe(1)
    s.redo()
    expect(s.mesh.colors[nearest(1) * 3 + 1]).toBeLessThan(0.2)
  })

  it('starts from the mesh colours and paints white back with Ctrl', () => {
    const { positions, indices } = symmetricSphere()
    const colors = new Float32Array(positions.length).fill(0.5)
    const s = new SculptSession(positions, indices, { colors })
    expect(s.mesh.colors[0]).toBe(0.5)
    dabAt(s, 0, 1, 0, 0.3, paintBrush, { invert: true, color: [0, 0, 1], hardness: 0.9, strength: 1 })
    expect(s.mesh.colors[0]).toBeCloseTo(1)
    expect(s.toSourceColors()).not.toBeNull()
  })
})

describe('P1 brushes', () => {
  /** Flat 41 × 41 grid on XZ (2 × 2), with an optional bump at the centre (height h). */
  function grid(h = 0) {
    const n = 41
    const pos: number[] = []
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -1 + (2 * i) / (n - 1), z = -1 + (2 * j) / (n - 1)
      pos.push(x, h * Math.max(0, 1 - Math.hypot(x, z) / 0.3), z)
    }
    const idx: number[] = []
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
    }
    return new SculptSession(Float32Array.from(pos), Uint32Array.from(idx))
  }
  const centre = (n = 41) => ((n - 1) / 2) * n + (n - 1) / 2
  const y = (s: SculptSession, v: number) => s.mesh.positions[v * 3 + 1]!
  const dab = (s: SculptSession, brush: Parameters<SculptSession['applyDab']>[0], extra: Partial<BrushParams> = {}) => {
    const up = s.mesh.normals[centre() * 3 + 1]! >= 0 ? 1 : -1
    return s.applyDab(brush, { center: [0, y(s, centre()), 0], normal: [0, up, 0], pressure: 1 }, params(0.5, { strength: 1, hardness: 0.5, ...extra }))
  }
  // The grid's winding decides which side is "up"; brushes follow its normals.
  const up = (s: SculptSession) => Math.sign(s.mesh.normals[centre() * 3 + 1]!)

  it('scrape shaves a bump and fill raises a dent', () => {
    const bump = grid(0.2)
    const before = y(bump, centre())
    dab(bump, scrapeBrush)
    expect(y(bump, centre())).toBeLessThan(before)
    const dent = grid(-0.2)
    const low = y(dent, centre())
    dab(dent, fillBrush)
    expect(y(dent, centre())).toBeGreaterThan(low)
    // Scrape leaves a dent alone (nothing sticks out above its plane at the centre).
    const dent2 = grid(-0.2)
    dab(dent2, scrapeBrush)
    expect(y(dent2, centre())).toBeCloseTo(-0.2, 5)
  })

  it('crease and carve cut in, clay buildup raises, polish keeps a flat surface flat', () => {
    for (const b of [creaseBrush, carveBrush]) {
      const s = grid()
      dab(s, b)
      expect(y(s, centre()) * up(s)).toBeLessThan(0)
    }
    const c = grid()
    dab(c, clayBuildupBrush)
    expect(y(c, centre()) * up(c)).toBeGreaterThan(0)
    const p = grid()
    dab(p, polishBrush)
    let maxY = 0
    for (let v = 0; v < p.mesh.vertexCount; v++) maxY = Math.max(maxY, Math.abs(y(p, v)))
    expect(maxY).toBeLessThan(1e-6)
  })
})

describe('brush alphas', () => {
  it('shapes the dab with the stamp and keeps mirrored dabs exactly symmetric', () => {
    const alpha = proceduralAlpha('square', 64)
    expect(sampleAlpha(alpha, 0, 0)).toBe(1)
    expect(sampleAlpha(alpha, 0.95, 0)).toBe(0)
    expect(sampleAlpha(alpha, 1.5, 0)).toBe(0)
    const { positions, indices } = symmetricSphere()
    const plain = new SculptSession(positions, indices)
    const stamped = new SculptSession(positions, indices)
    stamped.symmetry = { x: true, y: false, z: false }
    const a = dabAt(plain, 1, 0.2, 0.3, 0.5, drawBrush)
    const b = dabAt(stamped, 1, 0.2, 0.3, 0.5, drawBrush, { alpha: proceduralAlpha('dots', 64) })
    expect(b.verts.length).toBeGreaterThan(0)
    // The dotted stamp leaves some vertices of the brush circle untouched.
    let movedPlain = 0, movedStamped = 0
    for (let v = 0; v < plain.mesh.vertexCount; v++) {
      const d = (s: SculptSession) => Math.hypot(s.mesh.positions[v * 3]! - positions[v * 3]!, s.mesh.positions[v * 3 + 1]! - positions[v * 3 + 1]!, s.mesh.positions[v * 3 + 2]! - positions[v * 3 + 2]!)
      if (d(plain) > 1e-6 && plain.mesh.positions[v * 3]! > 0) movedPlain++
      if (d(stamped) > 1e-6 && stamped.mesh.positions[v * 3]! > 0) movedStamped++
    }
    expect(movedStamped).toBeLessThan(movedPlain)
    expect(a.verts.length).toBeGreaterThan(0)
    // Mirror symmetry is exact with an alpha: each moved vertex has its mirror moved the same.
    const p = stamped.mesh.positions
    for (let v = 0; v < stamped.mesh.vertexCount; v++) {
      if (positions[v * 3]! <= 0) continue
      // Find the mirror vertex (x → −x).
      let m = -1
      for (let u = 0; u < stamped.mesh.vertexCount; u++) {
        if (Math.abs(positions[u * 3]! + positions[v * 3]!) < 1e-6 && Math.abs(positions[u * 3 + 1]! - positions[v * 3 + 1]!) < 1e-6 && Math.abs(positions[u * 3 + 2]! - positions[v * 3 + 2]!) < 1e-6) {
          m = u
          break
        }
      }
      if (m < 0) continue
      expect(p[v * 3]!).toBeCloseTo(-p[m * 3]!, 5)
      expect(p[v * 3 + 1]!).toBeCloseTo(p[m * 3 + 1]!, 5)
    }
  })
})
