/**
 * Inverse kinematics (B11.3), pure TS: cyclic coordinate descent over a chain of bones. Each
 * pass turns every bone, from the end towards the root, so the effector points at the target;
 * a few passes converge for arms and legs. Bones keep their positions and scales: only
 * rotations change. A fully straight chain is nudged around its bones' local X (the bend axis of
 * the generated humanoid's elbows and knees) so it can fold towards a closer target.
 */
import { composeTRS, invert, multiply, type Mat4, type TRS } from '../mesh/transform'
import { eulerXYZ, type V3 } from './rig'

export interface IkOptions {
  iterations?: number
  /** Stop when the effector is this close to the target (world units). */
  tolerance?: number
}

export interface IkResult {
  /** New local rotation (Euler XYZ) of each chain bone, root first. */
  rotations: V3[]
  /** Effector distance to the target after solving. */
  error: number
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
const apply = (m: Mat4, p: V3): V3 => [
  m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
  m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
  m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
]

/** World matrix rotating by `angle` around the unit `axis` through `pivot`. */
function rotationAbout(pivot: V3, axis: V3, angle: number): Mat4 {
  const [x, y, z] = axis
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c
  const m = new Float64Array(16)
  m[0] = t * x * x + c
  m[1] = t * x * y + s * z
  m[2] = t * x * z - s * y
  m[4] = t * x * y - s * z
  m[5] = t * y * y + c
  m[6] = t * y * z + s * x
  m[8] = t * x * z + s * y
  m[9] = t * y * z - s * x
  m[10] = t * z * z + c
  m[15] = 1
  // Translate so the pivot stays put: p' = R(p − pivot) + pivot.
  const rp = [m[0]! * pivot[0] + m[4]! * pivot[1] + m[8]! * pivot[2], m[1]! * pivot[0] + m[5]! * pivot[1] + m[9]! * pivot[2], m[2]! * pivot[0] + m[6]! * pivot[1] + m[10]! * pivot[2]]
  m[12] = pivot[0] - rp[0]!
  m[13] = pivot[1] - rp[1]!
  m[14] = pivot[2] - rp[2]!
  return m
}

/**
 * Solves a chain. `parentWorld` is the world matrix of the chain root's parent, `chain` the
 * local transforms root first (each bone the child of the previous one), `effector` a point in
 * the last bone's local space (e.g. the dragged child bone's position) and `target` where it
 * should go, in world space.
 */
export function solveIk(parentWorld: Mat4, chain: readonly TRS[], effector: V3, target: V3, opts: IkOptions = {}): IkResult {
  const iterations = opts.iterations ?? 24
  const tolerance = opts.tolerance ?? 1e-4
  const locals = chain.map((t) => ({ position: [...t.position] as V3, rotation: [...t.rotation] as V3, scale: [...t.scale] as V3 }))
  const worlds = (): Mat4[] => {
    const out: Mat4[] = []
    let m = parentWorld
    for (const l of locals) {
      m = multiply(m, composeTRS(l))
      out.push(m)
    }
    return out
  }
  let w = worlds()
  const effectorWorld = () => apply(w[w.length - 1]!, effector)
  let error = len(sub(effectorWorld(), target))
  for (let it = 0; it < iterations && error > tolerance; it++) {
    for (let i = locals.length - 1; i >= 0; i--) {
      const head: V3 = [w[i]![12]!, w[i]![13]!, w[i]![14]!]
      const a = sub(effectorWorld(), head)
      const b = sub(target, head)
      const la = len(a), lb = len(b)
      if (la < 1e-9 || lb < 1e-9) continue
      let axis = cross(a, b)
      let angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb))))
      if (len(axis) < 1e-9 * la * lb) {
        // Aligned already: only a straight chain that must fold gets a small bend.
        if (i === locals.length - 1 || Math.abs(la - lb) < tolerance) continue
        const m = w[i]!
        axis = [m[0]!, m[1]!, m[2]!] // the bone's local X in world space
        angle = 0.05
      }
      const al = len(axis)
      axis = [axis[0] / al, axis[1] / al, axis[2] / al]
      const rotated = multiply(rotationAbout(head, axis, angle), w[i]!)
      const pw = i ? w[i - 1]! : parentWorld
      const local = multiply(invert(pw)!, rotated)
      // Keep the scale out of the rotation (bones are rarely scaled; normalise the columns).
      const s = locals[i]!.scale
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) local[c * 4 + r]! /= s[c] || 1
      locals[i]!.rotation = eulerXYZ(local)
      w = worlds()
    }
    error = len(sub(effectorWorld(), target))
  }
  return { rotations: locals.map((l) => l.rotation), error }
}
