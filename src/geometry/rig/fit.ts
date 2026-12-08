/**
 * Fits the humanoid template to the actual mesh (B11.2): each joint moves to the centre of the
 * mesh's cross-section where it sits — a horizontal slab for the spine and legs, a vertical
 * slab across the arm for T-pose arms — so bones run through the middle of the limbs even when
 * the arms droop, the legs are apart or the proportions are unusual. Joints whose slab finds too
 * few vertices keep the template position. Pure TS.
 */
import { fitHand } from './hand'
import { addFingers, humanoidSpecs, type BoneSpec, type Box, type HumanoidOptions, type V3 } from './rig'

const MIN_SAMPLES = 6

interface Slab {
  axis: 0 | 1
  at: number
  half: number
  keep: (x: number, y: number, z: number) => boolean
}

/**
 * Centre of the cross-section inside the slab: the middle of its outline (bounding box), not the
 * vertex average, so dense areas (a face, fingers) do not pull the joint towards them.
 */
function centroid(p: Float32Array, slab: Slab): V3 | null {
  const min: V3 = [Infinity, Infinity, Infinity]
  const max: V3 = [-Infinity, -Infinity, -Infinity]
  let n = 0
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!
    const v = slab.axis === 0 ? x : y
    if (Math.abs(v - slab.at) > slab.half || !slab.keep(x, y, z)) continue
    if (x < min[0]) min[0] = x
    if (y < min[1]) min[1] = y
    if (z < min[2]) min[2] = z
    if (x > max[0]) max[0] = x
    if (y > max[1]) max[1] = y
    if (z > max[2]) max[2] = z
    n++
  }
  return n >= MIN_SAMPLES ? [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] : null
}

/** Vertex count and front-to-back (Z) extent of the slab. */
function depth(p: Float32Array, slab: Slab): { n: number; dz: number } {
  let z0 = Infinity, z1 = -Infinity, n = 0
  for (let i = 0; i < p.length; i += 3) {
    const v = slab.axis === 0 ? p[i]! : p[i + 1]!
    if (Math.abs(v - slab.at) > slab.half || !slab.keep(p[i]!, p[i + 1]!, p[i + 2]!)) continue
    z0 = Math.min(z0, p[i + 2]!), z1 = Math.max(z1, p[i + 2]!)
    n++
  }
  return { n, dz: n ? z1 - z0 : 0 }
}

/**
 * Wrist of a T-pose arm along X: the hand widens (palm, thumb) where the forearm ends, so the
 * wrist is the outermost section, in the stretch where a wrist can be, that is still about as
 * thin as the forearm.
 */
function findWrist(p: Float32Array, tipX: number, sx: number, h: number, keep: Slab['keep']): number | null {
  const samples: { x: number; dz: number }[] = []
  for (let d = 0.17 * h; d >= 0.07 * h; d -= 0.005 * h) {
    const x = tipX - sx * d
    const { n, dz } = depth(p, { axis: 0, at: x, half: h * 0.008, keep })
    if (n >= MIN_SAMPLES) samples.push({ x, dz })
  }
  if (samples.length < 3) return null
  // Reference forearm thickness: the median of the innermost sections (a median, because sparse
  // edge loops can catch only a sliver of the limb).
  const inner = samples.slice(0, Math.max(3, Math.ceil(samples.length * 0.3))).map((s) => s.dz).sort((a, b) => a - b)
  const forearm = inner[Math.floor(inner.length / 2)]!
  let wrist: number | null = null
  for (const s of samples) if (s.dz <= forearm * 1.12) wrist = s.x // outward order: keep the last
  return wrist
}

/** Template joints of the humanoid, then refined from `positions` (world, Y up, facing +Z). */
export function fitHumanoid(positions: Float32Array, box: Box, options: HumanoidOptions = {}): BoneSpec[] {
  const specs = humanoidSpecs(box)
  const h = box.max[1] - box.min[1]
  const y0 = box.min[1]
  const cx = (box.min[0] + box.max[0]) / 2
  const slab = h * 0.02
  const torso = h * 0.13 // half width that belongs to the body, not the arms
  // T-pose: the arms stretch out from the shoulders. The whole box is not enough for cartoon
  // proportions (big head, short arms: the span is under 0.6 × the height), so also look for
  // anything reaching far from the centre between 55 % and 92 % of the height, where arms
  // hanging at the sides stay within the shoulders and the hair.
  let reachOut = 0
  for (let i = 0; i < positions.length; i += 3) {
    const fy = (positions[i + 1]! - y0) / h
    if (fy < 0.55 || fy > 0.92) continue
    reachOut = Math.max(reachOut, Math.abs(positions[i]! - cx))
  }
  const tpose = box.max[0] - box.min[0] > 0.6 * h || reachOut > 0.25 * h

  // Joint name → refined position (heads are joints; tails are the next joint or an end point).
  const joints = new Map<string, V3>()
  const at = (fy: number) => y0 + fy * h

  // Spine: horizontal slabs within the torso width.
  // Neck and head use a narrow band so T-pose shoulders and arms stay out.
  const spineY: [string, number, number][] = [['pelvis', 0.5, torso], ['spine', 0.62, torso], ['chest', 0.73, torso], ['neck', 0.83, h * 0.05], ['top', 0.93, h * 0.07]]
  for (const [name, fy, width] of spineY) {
    const c = centroid(positions, { axis: 1, at: at(fy), half: slab, keep: (x) => Math.abs(x - cx) < width })
    if (c) joints.set(name, [c[0], at(fy), c[2]])
  }

  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    const onSide = (x: number) => (x - cx) * sx > h * 0.01
    // Legs: one side of the body, below the crotch.
    for (const [name, fy] of [['hip', 0.47], ['knee', 0.27], ['ankle', 0.05]] as const) {
      const c = centroid(positions, { axis: 1, at: at(fy), half: slab, keep: (x) => onSide(x) && Math.abs(x - cx) < h * 0.25 })
      if (c) joints.set(`${name}.${side}`, [c[0], name === 'hip' ? at(0.5) : at(fy), c[2]])
    }
    // Toe tip: the most forward point of the foot.
    let toe: V3 | null = null
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!
      if (y > at(0.06) || !onSide(x) || Math.abs(x - cx) > h * 0.25) continue
      if (!toe || z > toe[2]) toe = [x, y, z]
    }
    if (toe) {
      const ankle = joints.get(`ankle.${side}`)
      const x = ankle?.[0] ?? toe[0]
      const tz = toe[2] - h * 0.02
      joints.set(`toe.${side}`, [x, at(0.01), tz])
      // Ball of the foot, where the toes bend: about 70% of the way from the ankle to the tip.
      if (ankle) joints.set(`ball.${side}`, [x, at(0.015), ankle[2] + (tz - ankle[2]) * 0.7])
    }

    if (tpose) {
      // Arms along X: vertical slabs across the arm, outside the torso.
      const reach = Math.max(Math.abs(box.max[0] - cx), Math.abs(box.min[0] - cx))
      const along = (f: number) => cx + sx * (h * 0.12 + (reach - h * 0.12) * f)
      const arm = (f: number) => centroid(positions, { axis: 0, at: along(f), half: slab, keep: (x, y) => (x - cx) * sx > torso && y > at(0.6) })
      // Fingertip: the farthest point along X, at the hand's height.
      let tip: V3 | null = null
      for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!
        if ((x - cx) * sx < torso || y < at(0.6)) continue
        if (!tip || (x - cx) * sx > (tip[0] - cx) * sx) tip = [x, y, z]
      }
      const armKeep: Slab['keep'] = (x, y) => (x - cx) * sx > torso && y > at(0.6)
      const shoulder = arm(0.02)
      const wristX = tip ? findWrist(positions, tip[0], sx, h, armKeep) : null
      const wc = wristX === null ? null : centroid(positions, { axis: 0, at: wristX, half: h * 0.008, keep: armKeep })
      const wrist: V3 | null = wc && wristX !== null ? [wristX, wc[1], wc[2]] : arm(0.85)
      // Elbow a little past the middle of shoulder → wrist (the upper arm is the longer).
      const elbowX = shoulder && wrist ? shoulder[0] + (wrist[0] - shoulder[0]) * 0.53 : along(0.45)
      const elbow = centroid(positions, { axis: 0, at: elbowX, half: slab, keep: armKeep })
      if (shoulder) joints.set(`shoulder.${side}`, shoulder)
      if (elbow) joints.set(`elbow.${side}`, elbow)
      if (wrist) joints.set(`wrist.${side}`, wrist)
      if (tip && wrist) joints.set(`tip.${side}`, [tip[0], wrist[1], wrist[2]])
    }
  }

  const J = (name: string) => joints.get(name)
  const set = (bone: string, head?: V3, tail?: V3) => {
    const b = specs.find((s) => s.name === bone)
    if (!b) return
    if (head) b.head = head
    if (tail) b.tail = tail
  }
  set('Hips', J('pelvis'), J('spine'))
  set('Spine', J('spine'), J('chest'))
  set('Chest', J('chest'))
  // The skull sits on the neck behind the face: the head joint is placed between the neck
  // column and the centre of the head (a slab at chin height would be pulled forward by the jaw).
  const neckJ = J('neck')
  const top = J('top')
  if (neckJ && top) joints.set('head', [neckJ[0] + (top[0] - neckJ[0]) * 0.3, at(0.88), neckJ[2] + (top[2] - neckJ[2]) * 0.3])
  const head = J('head')
  if (neckJ) set('Neck', [neckJ[0], at(0.84), neckJ[2]], head)
  set('Chest', undefined, neckJ ? [neckJ[0], at(0.84), neckJ[2]] : undefined)
  if (head) set('Head', head, [top?.[0] ?? head[0], box.max[1], top?.[2] ?? head[2]])
  for (const side of ['L', 'R'] as const) {
    const neck = J('neck')
    const shoulder = J(`shoulder.${side}`)
    if (shoulder) set(`Shoulder.${side}`, neck ? [neck[0] + (shoulder[0] - neck[0]) * 0.15, shoulder[1], neck[2]] : undefined, shoulder)
    set(`UpperArm.${side}`, shoulder, J(`elbow.${side}`))
    set(`LowerArm.${side}`, J(`elbow.${side}`), J(`wrist.${side}`))
    set(`Hand.${side}`, J(`wrist.${side}`), J(`tip.${side}`))
    set(`UpperLeg.${side}`, J(`hip.${side}`), J(`knee.${side}`))
    set(`LowerLeg.${side}`, J(`knee.${side}`), J(`ankle.${side}`))
    set(`Foot.${side}`, J(`ankle.${side}`), J(`ball.${side}`))
    set(`Toes.${side}`, J(`ball.${side}`), J(`toe.${side}`))
  }
  // Keep every child's head on its parent's tail where the template chains them.
  for (const b of specs) {
    const parent = b.parent ? specs.find((s) => s.name === b.parent) : undefined
    if (parent && !b.name.startsWith('Shoulder') && !b.name.startsWith('UpperLeg')) {
      const d = Math.hypot(b.head[0] - parent.tail[0], b.head[1] - parent.tail[1], b.head[2] - parent.tail[2])
      if (d < h * 0.03) b.head = [...parent.tail] as V3
    }
  }
  if (options.fingers) {
    addFingers(specs, (side) => {
      const hand = specs.find((s) => s.name === `Hand.${side}`)!
      return fitHand(positions, hand.head, hand.tail, side)
    })
  }
  return specs
}
