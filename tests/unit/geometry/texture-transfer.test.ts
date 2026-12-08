import { describe, expect, it } from 'vitest'
import { closestOnTriangle, mergeTransfer, transferMaps, type SourceMap } from '@/geometry/bake/transfer'
import { createSphere } from '@/geometry/primitives'
import { smartUnwrap } from '@/geometry/uv/unwrap'
import type { MeshData } from '@/geometry/mesh/mesh-data'

/** A map that is red where the source UV's v says "top half" and blue elsewhere. */
function halves(size: number, topIsHighV: boolean): SourceMap {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size
    const top = topIsHighV ? v > 0.5 : v < 0.5
    for (let x = 0; x < size; x++) data.set(top ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * size + x) * 4)
  }
  return { width: size, height: size, data }
}

/** Colour of an RGBA image at a UV (nearest texel). */
function at(rgba: Uint8ClampedArray, size: number, u: number, v: number): number[] {
  const x = Math.min(size - 1, Math.max(0, Math.floor(u * size)))
  const y = Math.min(size - 1, Math.max(0, Math.floor(v * size)))
  return Array.from(rgba.subarray((y * size + x) * 4, (y * size + x) * 4 + 4))
}

describe('texture transfer', () => {
  it('finds the closest point of a triangle', () => {
    const a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [1, 0, 0], c: [number, number, number] = [0, 1, 0]
    expect(closestOnTriangle([0.25, 0.25, 1], a, b, c)).toMatchObject({ u: 0.25, v: 0.25, d2: 1 })
    expect(closestOnTriangle([2, -1, 0], a, b, c)).toMatchObject({ u: 1, v: 0 }) // vertex b
    const edge = closestOnTriangle([1, 1, 0], a, b, c) // edge bc
    expect(edge.u).toBeCloseTo(0.5)
    expect(edge.v).toBeCloseTo(0.5)
  })

  it('keeps the look on a remeshed, unwrapped-again version of the surface', () => {
    const source = createSphere(0.5, 32, 16)
    expect(source.uvs).toBeDefined()
    // Which way the source UVs run: v of the topmost vertex.
    let top = 0
    for (let i = 0; i < source.positions.length / 3; i++) if (source.positions[i * 3 + 1]! > source.positions[top * 3 + 1]!) top = i
    const map = halves(64, source.uvs![top * 2 + 1]! > 0.5)
    // Another topology and another UV layout: what remeshing + automatic unwrapping produce.
    const target: MeshData = smartUnwrap(createSphere(0.5, 20, 10), { margin: 0.02 })
    const size = 128
    const out = transferMaps(source, { baseColor: map }, target, { size, cage: 0.05 })
    expect(out.rayHits + out.nearest).toBeGreaterThan(0)
    let checked = 0
    const tuv = target.uvs!
    for (let i = 0; i < target.positions.length / 3; i++) {
      const y = target.positions[i * 3 + 1]!
      if (Math.abs(y) < 0.15) continue // the equator is where the colours meet
      // A vertex's UV sits on a triangle corner: sample slightly inside by averaging its triangles' centres.
      const color = at(out.maps.baseColor!, size, tuv[i * 2]!, tuv[i * 2 + 1]!)
      if (color[3] === 0) continue // corner texel outside every triangle
      expect(color[0]! > 128).toBe(y > 0)
      expect(color[2]! > 128).toBe(y < 0)
      checked++
    }
    expect(checked).toBeGreaterThan(50)
  })

  it('reads and writes texels in the glTF UV convention (row 0 = v 0)', () => {
    // A square whose source UVs fill the image and whose target UVs use only its top half:
    // the colour at source v must land at target v / 2, read from image row v (not 1 − v).
    const plane = (vScale: number): MeshData => ({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 1, vScale, 0, vScale]),
    })
    const size = 32
    const data = new Uint8ClampedArray(size * size * 4)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([Math.round((y / (size - 1)) * 255), 0, 0, 255], (y * size + x) * 4)
    const out = transferMaps(plane(1), { c: { width: size, height: size, data } }, plane(0.5), { size, cage: 0.01 })
    // Target v = 0.375 ↔ source v = 0.75: image row 0.75 of the source, red about 190.
    expect(at(out.maps.c!, size, 0.5, 0.375)[0]).toBeGreaterThan(170)
    expect(at(out.maps.c!, size, 0.5, 0.375)[0]).toBeLessThan(210)
    // The bottom half of the target image is outside its UV layout.
    expect(out.mask[Math.floor(0.75 * size) * size + size / 2]).toBe(0)
  })

  it('bakes bands of rows that merge into the whole image', () => {
    const source = createSphere(0.5, 16, 8)
    const target = smartUnwrap(createSphere(0.5, 12, 6), { margin: 0.02 })
    const map = halves(32, true)
    const whole = transferMaps(source, { c: map }, target, { size: 64, cage: 0.05 })
    const merged = transferMaps(source, { c: map }, target, { size: 64, cage: 0.05, rows: [0, 32] })
    mergeTransfer(merged, transferMaps(source, { c: map }, target, { size: 64, cage: 0.05, rows: [32, 64] }))
    expect(Array.from(merged.mask)).toEqual(Array.from(whole.mask))
    expect(Array.from(merged.maps.c!)).toEqual(Array.from(whole.maps.c!))
  })

  it('re-orients tangent-space normal maps instead of copying them', () => {
    // A flat normal map (straight up in tangent space) must stay flat on any UV layout.
    const flat: SourceMap = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(0).map((_, k) => [128, 128, 255, 255][k % 4]!), normal: true }
    const source = createSphere(0.5, 24, 12)
    const target = smartUnwrap(createSphere(0.5, 18, 9), { margin: 0.02 })
    const out = transferMaps(source, { normal: flat }, target, { size: 64, cage: 0.05 })
    let n = 0, z = 0
    for (let p = 0; p < 64 * 64; p++) {
      if (!out.mask[p]) continue
      z += out.maps.normal![p * 4 + 2]!
      n++
    }
    // Blue (the tangent-space "up") stays close to 255 on average: smooth vs flat normals differ a little.
    expect(z / n).toBeGreaterThan(240)
  })
})
