/**
 * Quadruped skeleton (B11.2), pure TS: a template fitted to the model's bounds (Y up, head
 * towards +Z, left side = +X), then refined from the mesh: the spine follows the centre of the
 * body's cross-sections along its length, each leg the centre of its own column of vertices.
 * Bones: hips, three spine bones, chest, neck (2), head, tail (3), and per side front leg
 * (shoulder, upper, lower, foot) and hind leg (upper, lower, foot, toes).
 */
import type { BoneSpec, Box, V3 } from './rig'

const MIN_SAMPLES = 6

interface Cloud {
  p: Float32Array
}

/** Outline centre of the vertices accepted by `keep` (null when too few). */
function centre(c: Cloud, keep: (x: number, y: number, z: number) => boolean): V3 | null {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]
  let n = 0
  const p = c.p
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!
    if (!keep(x, y, z)) continue
    if (x < lo[0]) lo[0] = x
    if (y < lo[1]) lo[1] = y
    if (z < lo[2]) lo[2] = z
    if (x > hi[0]) hi[0] = x
    if (y > hi[1]) hi[1] = y
    if (z > hi[2]) hi[2] = z
    n++
  }
  return n >= MIN_SAMPLES ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] : null
}

/** Template joints from the bounds only. */
export function quadrupedSpecs(box: Box): BoneSpec[] {
  const L = box.max[2] - box.min[2]
  const H = box.max[1] - box.min[1]
  const W = box.max[0] - box.min[0]
  const cx = (box.min[0] + box.max[0]) / 2
  const P = (x: number, fy: number, fz: number): V3 => [cx + x * W, box.min[1] + fy * H, box.min[2] + fz * L]
  const spineY = 0.68
  const specs: BoneSpec[] = [
    { name: 'Hips', parent: null, head: P(0, spineY, 0.22), tail: P(0, spineY, 0.32) },
    { name: 'Spine', parent: 'Hips', head: P(0, spineY, 0.32), tail: P(0, spineY + 0.02, 0.44) },
    { name: 'Spine1', parent: 'Spine', head: P(0, spineY + 0.02, 0.44), tail: P(0, spineY + 0.03, 0.56) },
    { name: 'Chest', parent: 'Spine1', head: P(0, spineY + 0.03, 0.56), tail: P(0, spineY + 0.04, 0.7) },
    { name: 'Neck', parent: 'Chest', head: P(0, spineY + 0.04, 0.7), tail: P(0, spineY + 0.12, 0.8) },
    { name: 'Neck1', parent: 'Neck', head: P(0, spineY + 0.12, 0.8), tail: P(0, spineY + 0.2, 0.87) },
    { name: 'Head', parent: 'Neck1', head: P(0, spineY + 0.2, 0.87), tail: P(0, spineY + 0.16, 1) },
    { name: 'Tail', parent: 'Hips', head: P(0, spineY, 0.2), tail: P(0, spineY - 0.04, 0.13) },
    { name: 'Tail1', parent: 'Tail', head: P(0, spineY - 0.04, 0.13), tail: P(0, spineY - 0.1, 0.06) },
    { name: 'Tail2', parent: 'Tail1', head: P(0, spineY - 0.1, 0.06), tail: P(0, spineY - 0.18, 0) },
  ]
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    const x = sx * 0.3
    specs.push(
      { name: `Shoulder.${side}`, parent: 'Chest', head: P(sx * 0.08, spineY, 0.66), tail: P(x, spineY - 0.1, 0.66) },
      { name: `FrontUpperLeg.${side}`, parent: `Shoulder.${side}`, head: P(x, spineY - 0.1, 0.66), tail: P(x, 0.32, 0.67) },
      { name: `FrontLowerLeg.${side}`, parent: `FrontUpperLeg.${side}`, head: P(x, 0.32, 0.67), tail: P(x, 0.06, 0.66) },
      { name: `FrontFoot.${side}`, parent: `FrontLowerLeg.${side}`, head: P(x, 0.06, 0.66), tail: P(x, 0.01, 0.71) },
      { name: `HindUpperLeg.${side}`, parent: 'Hips', head: P(x, spineY - 0.08, 0.24), tail: P(x, 0.38, 0.28) },
      { name: `HindLowerLeg.${side}`, parent: `HindUpperLeg.${side}`, head: P(x, 0.38, 0.28), tail: P(x, 0.14, 0.2) },
      { name: `HindFoot.${side}`, parent: `HindLowerLeg.${side}`, head: P(x, 0.14, 0.2), tail: P(x, 0.03, 0.22) },
      { name: `HindToes.${side}`, parent: `HindFoot.${side}`, head: P(x, 0.03, 0.22), tail: P(x, 0.01, 0.27) },
    )
  }
  return specs
}

/** The template refined from `positions` (world, Y up, head towards +Z). */
export function fitQuadruped(positions: Float32Array, box: Box): BoneSpec[] {
  const specs = quadrupedSpecs(box)
  const c: Cloud = { p: positions }
  const L = box.max[2] - box.min[2]
  const H = box.max[1] - box.min[1]
  const W = box.max[0] - box.min[0]
  const cx = (box.min[0] + box.max[0]) / 2
  const zAt = (f: number) => box.min[2] + f * L
  const yAt = (f: number) => box.min[1] + f * H
  const slab = L * 0.025
  // Body: cross-sections across Z, only above the legs (the belly line is about 45% up).
  const body = (fz: number) => centre(c, (_x, y, z) => Math.abs(z - zAt(fz)) < slab && y > yAt(0.45))
  // Legs: horizontal slabs inside each leg's quadrant (side of the body, front or back half).
  const leg = (sx: number, front: boolean, fy: number) =>
    centre(c, (x, y, z) => Math.abs(y - yAt(fy)) < H * 0.025 && (x - cx) * sx > W * 0.04 && (front ? z > zAt(0.5) && z < zAt(0.85) : z < zAt(0.5) && z > zAt(0.1)))
  const set = (bone: string, head?: V3 | null, tail?: V3 | null) => {
    const b = specs.find((s) => s.name === bone)
    if (!b) return
    if (head) b.head = head
    if (tail) b.tail = tail
  }
  // Spine joints at the body's centre line, slightly above it (the spine runs along the back).
  const spineAt = (fz: number): V3 | null => {
    const m = body(fz)
    if (!m) return null
    // The top of the section: the highest point near the centre line.
    let top = -Infinity
    for (let i = 0; i < positions.length; i += 3) {
      if (Math.abs(positions[i + 2]! - zAt(fz)) < slab && Math.abs(positions[i]! - m[0]) < W * 0.1) top = Math.max(top, positions[i + 1]!)
    }
    return [m[0], isFinite(top) ? m[1] + (top - m[1]) * 0.35 : m[1], zAt(fz)]
  }
  const s = [0.22, 0.32, 0.44, 0.56, 0.7].map(spineAt)
  set('Hips', s[0], s[1])
  set('Spine', s[1], s[2])
  set('Spine1', s[2], s[3])
  set('Chest', s[3], s[4])
  // Neck and head: sections across Z near the front, at any height above the shoulders.
  const front = (fz: number) => centre(c, (_x, y, z) => Math.abs(z - zAt(fz)) < slab && y > yAt(0.55))
  const n1 = front(0.8), n2 = front(0.87)
  let tip: V3 | null = null
  for (let i = 0; i < positions.length; i += 3) if (!tip || positions[i + 2]! > tip[2]) tip = [positions[i]!, positions[i + 1]!, positions[i + 2]!]
  set('Neck', s[4], n1)
  set('Neck1', n1, n2)
  if (n2) set('Head', n2, tip ? [n2[0], n2[1], tip[2] - L * 0.02] : null)
  // Tail: the vertices behind the hips.
  const t1 = centre(c, (_x, y, z) => Math.abs(z - zAt(0.13)) < slab && y > yAt(0.3))
  const t2 = centre(c, (_x, y, z) => Math.abs(z - zAt(0.06)) < slab && y > yAt(0.2))
  let back: V3 | null = null
  for (let i = 0; i < positions.length; i += 3) if (!back || positions[i + 2]! < back[2]) back = [positions[i]!, positions[i + 1]!, positions[i + 2]!]
  set('Tail', s[0] ? [s[0][0], s[0][1], zAt(0.2)] : null, t1)
  set('Tail1', t1, t2)
  set('Tail2', t2, back)
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    const f = [0.55, 0.32, 0.06].map((fy) => leg(sx, true, fy))
    const h = [0.55, 0.38, 0.14, 0.03].map((fy) => leg(sx, false, fy))
    if (f[0] && s[4]) set(`Shoulder.${side}`, [s[4][0] + (f[0][0] - s[4][0]) * 0.25, s[4][1] - H * 0.05, f[0][2]], f[0])
    set(`FrontUpperLeg.${side}`, f[0], f[1])
    set(`FrontLowerLeg.${side}`, f[1], f[2])
    if (f[2]) set(`FrontFoot.${side}`, f[2], [f[2][0], yAt(0.01), f[2][2] + L * 0.05])
    set(`HindUpperLeg.${side}`, h[0], h[1])
    set(`HindLowerLeg.${side}`, h[1], h[2])
    set(`HindFoot.${side}`, h[2], h[3])
    if (h[3]) set(`HindToes.${side}`, h[3], [h[3][0], yAt(0.01), h[3][2] + L * 0.05])
  }
  // Keep chains connected where the template chains them.
  for (const b of specs) {
    const parent = b.parent ? specs.find((x) => x.name === b.parent) : undefined
    if (!parent || b.name.startsWith('Shoulder') || b.name.startsWith('HindUpperLeg') || b.name === 'Tail') continue
    const d = Math.hypot(b.head[0] - parent.tail[0], b.head[1] - parent.tail[1], b.head[2] - parent.tail[2])
    if (d < Math.max(L, H) * 0.06) b.head = [...parent.tail] as V3
  }
  return specs
}
