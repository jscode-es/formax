/** Small quaternion helpers for rigs and motions ([x, y, z, w]; Euler in three.js XYZ order). */
export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]

export const IDENTITY: Quat = [0, 0, 0, 1]

export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const qinv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]
export const qaxis = (axis: Vec3, rad: number): Quat => {
  const s = Math.sin(rad / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(rad / 2)]
}
export const qrot = (q: Quat, v: Vec3): Vec3 => {
  const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q))
  return [r[0], r[1], r[2]]
}
/** Shortest rotation taking unit vector `from` to unit vector `to`. */
export function qfromTo(from: Vec3, to: Vec3): Quat {
  const d = from[0] * to[0] + from[1] * to[1] + from[2] * to[2]
  if (d < -0.999999) {
    // Opposite: half turn about any axis perpendicular to `from`.
    const axis: Vec3 = Math.abs(from[0]) < 0.9 ? [0, -from[2], from[1]] : [-from[2], 0, from[0]]
    const l = Math.hypot(...axis)
    return [axis[0] / l, axis[1] / l, axis[2] / l, 0]
  }
  const c: Vec3 = [from[1] * to[2] - from[2] * to[1], from[2] * to[0] - from[0] * to[2], from[0] * to[1] - from[1] * to[0]]
  const w = 1 + d
  const l = Math.hypot(c[0], c[1], c[2], w)
  return [c[0] / l, c[1] / l, c[2] / l, w / l]
}
/** Euler XYZ (three.js order) → quaternion. */
export function quatFromEuler(e: Vec3): Quat {
  const c1 = Math.cos(e[0] / 2), c2 = Math.cos(e[1] / 2), c3 = Math.cos(e[2] / 2)
  const s1 = Math.sin(e[0] / 2), s2 = Math.sin(e[1] / 2), s3 = Math.sin(e[2] / 2)
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3]
}
/** Quaternion → Euler XYZ (three.js order). */
export function eulerFromQuat(q: Quat): Vec3 {
  const [x, y, z, w] = q
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w)
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w)
  const m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y)
  const ey = Math.asin(Math.max(-1, Math.min(1, m13)))
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ey, Math.atan2(-m12, m11)]
  return [Math.atan2(m32, m22), ey, 0]
}
/** Euler angles moved by whole turns to stay next to `prev` (no jumps between keys). */
export function unwrapEuler(e: Vec3, prev: Vec3 | null): Vec3 {
  if (!prev) return e
  return e.map((v, i) => v + 2 * Math.PI * Math.round((prev[i]! - v) / (2 * Math.PI))) as Vec3
}
