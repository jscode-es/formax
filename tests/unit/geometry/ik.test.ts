import { describe, expect, it } from 'vitest'
import { composeTRS, multiply, type TRS } from '@/geometry/mesh/transform'
import { solveIk } from '@/geometry/rig/ik'
import { buildBones, type V3 } from '@/geometry/rig/rig'

const identity = composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })

/** A straight arm along +X: upper arm 0→0.3, forearm 0.3→0.55, hand at 0.55. */
function arm(): { chain: TRS[]; hand: V3 } {
  const built = buildBones([
    { name: 'Upper', parent: null, head: [0, 0, 0], tail: [0.3, 0, 0] },
    { name: 'Lower', parent: 'Upper', head: [0.3, 0, 0], tail: [0.55, 0, 0] },
    { name: 'Hand', parent: 'Lower', head: [0.55, 0, 0], tail: [0.65, 0, 0] },
  ])
  return {
    chain: built.slice(0, 2).map((b) => ({ position: b.position, rotation: b.rotation, scale: [1, 1, 1] })),
    hand: built[2]!.position, // the hand bone's head in the forearm's space
  }
}

function effectorAt(chain: TRS[], rotations: V3[], effector: V3): V3 {
  let m = identity
  chain.forEach((t, i) => (m = multiply(m, composeTRS({ ...t, rotation: rotations[i]! }))))
  return [m[0]! * effector[0] + m[4]! * effector[1] + m[8]! * effector[2] + m[12]!, m[1]! * effector[0] + m[5]! * effector[1] + m[9]! * effector[2] + m[13]!, m[2]! * effector[0] + m[6]! * effector[1] + m[10]! * effector[2] + m[14]!]
}

describe('inverse kinematics', () => {
  it('reaches a target within the chain and keeps bone lengths', () => {
    const { chain, hand } = arm()
    const target: V3 = [0.3, -0.25, 0.2]
    const r = solveIk(identity, chain, hand, target)
    expect(r.error).toBeLessThan(1e-3)
    const p = effectorAt(chain, r.rotations, hand)
    expect(Math.hypot(p[0] - target[0], p[1] - target[1], p[2] - target[2])).toBeLessThan(1e-3)
  })

  it('folds a straight chain towards a closer target on the same line', () => {
    const { chain, hand } = arm()
    const r = solveIk(identity, chain, hand, [0.4, 0, 0])
    expect(r.error).toBeLessThan(1e-3)
  })

  it('stretches towards an unreachable target as far as it can', () => {
    const { chain, hand } = arm()
    const r = solveIk(identity, chain, hand, [0, 2, 0])
    const p = effectorAt(chain, r.rotations, hand)
    expect(p[1]).toBeGreaterThan(0.54)
    expect(r.error).toBeCloseTo(2 - 0.55, 2)
  })

  it('points the elbow at the pole without moving the hand', () => {
    const { chain, hand } = arm()
    const target: V3 = [0.4, 0, 0]
    for (const pole of [[0.2, 1, 0], [0.2, -1, 0], [0.2, 0, 1]] as V3[]) {
      const r = solveIk(identity, chain, hand, target, { pole })
      expect(r.error).toBeLessThan(1e-3)
      // The elbow is the forearm's head: the upper arm's tip.
      const elbow = effectorAt(chain.slice(0, 1), r.rotations.slice(0, 1), chain[1]!.position as V3)
      const side = elbow[0] * 0 + elbow[1] * pole[1] + elbow[2] * pole[2]
      expect(side).toBeGreaterThan(0.05)
    }
  })

  it('keeps every joint inside its limits', () => {
    const { chain, hand } = arm()
    const limit = { min: [-0.2, -0.2, -0.2] as V3, max: [0.2, 0.2, 0.2] as V3 }
    const r = solveIk(identity, chain, hand, [0, 0.5, 0], { limits: [limit, limit] })
    for (const rot of r.rotations) for (let k = 0; k < 3; k++) expect(Math.abs(rot[k]!)).toBeLessThanOrEqual(0.2 + 1e-9)
  })
})
