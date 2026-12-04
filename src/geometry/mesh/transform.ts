/**
 * TRS → 4×4 matrices without Three (src/geometry stays framework-free). Same conventions as
 * Three.js: column-major arrays, Euler order XYZ, so results match the viewport exactly.
 */
export type Mat4 = Float64Array

export interface TRS {
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
}

export function composeTRS({ position: p, rotation: r, scale: s }: TRS): Mat4 {
  const [a, b, c] = [Math.cos(r[0]), Math.cos(r[1]), Math.cos(r[2])]
  const [d, e, f] = [Math.sin(r[0]), Math.sin(r[1]), Math.sin(r[2])]
  // Three's makeRotationFromEuler, order 'XYZ'.
  const ae = a * c
  const af = a * f
  const be = d * c
  const bf = d * f
  const m = new Float64Array(16)
  m[0] = b * c * s[0]
  m[4] = -b * f * s[1]
  m[8] = e * s[2]
  m[1] = (af + be * e) * s[0]
  m[5] = (ae - bf * e) * s[1]
  m[9] = -d * b * s[2]
  m[2] = (bf - ae * e) * s[0]
  m[6] = (be + af * e) * s[1]
  m[10] = a * b * s[2]
  m[12] = p[0]
  m[13] = p[1]
  m[14] = p[2]
  m[15] = 1
  return m
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16)
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let v = 0
      for (let k = 0; k < 4; k++) v += a[k * 4 + row]! * b[col * 4 + k]!
      out[col * 4 + row] = v
    }
  }
  return out
}

/** Positions transformed by `m` (new array). */
export function transformPositions(positions: Float32Array, m: Mat4): Float32Array {
  const out = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!
    const y = positions[i + 1]!
    const z = positions[i + 2]!
    out[i] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!
    out[i + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!
    out[i + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!
  }
  return out
}

/** Determinant sign < 0 = mirrored transform (winding flips). */
export function mirrors(m: Mat4): boolean {
  const det = m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) - m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) + m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!)
  return det < 0
}
