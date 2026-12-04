import { describe, expect, it } from 'vitest'
import { boneWorlds, buildBones, humanoidSpecs, mirrorName } from '@/geometry/rig/rig'

describe('skeleton math', () => {
  it('builds local transforms that reproduce every head and tail', () => {
    const specs = humanoidSpecs({ min: [-0.9, 0, -0.2], max: [0.9, 1.8, 0.2] })
    const built = buildBones(specs)
    const worlds = boneWorlds(built)
    for (const s of specs) {
      const w = worlds.get(s.name)!
      const b = built.find((x) => x.name === s.name)!
      // Head = origin of the bone matrix; tail = origin + length along local +Y.
      expect(w[12]).toBeCloseTo(s.head[0], 6)
      expect(w[13]).toBeCloseTo(s.head[1], 6)
      expect(w[14]).toBeCloseTo(s.head[2], 6)
      expect(w[12]! + w[4]! * b.length).toBeCloseTo(s.tail[0], 6)
      expect(w[13]! + w[5]! * b.length).toBeCloseTo(s.tail[1], 6)
      expect(w[14]! + w[6]! * b.length).toBeCloseTo(s.tail[2], 6)
    }
  })

  it('makes a 19-bone humanoid with T-pose arms on wide models and hanging arms on narrow ones', () => {
    const wide = humanoidSpecs({ min: [-0.9, 0, -0.2], max: [0.9, 1.8, 0.2] })
    expect(wide).toHaveLength(19)
    const handL = wide.find((b) => b.name === 'Hand.L')!
    expect(handL.tail[0]).toBeCloseTo(0.9)
    expect(handL.tail[1]).toBeCloseTo(0.82 * 1.8)
    const narrow = humanoidSpecs({ min: [-0.4, 0, -0.2], max: [0.4, 1.8, 0.2] })
    expect(narrow.find((b) => b.name === 'Hand.L')!.tail[1]).toBeLessThan(0.5 * 1.8)
    expect(narrow.find((b) => b.name === 'UpperLeg.R')!.head[0]).toBeLessThan(0)
  })

  it('handles bones pointing straight down and mirrors names', () => {
    const [b] = buildBones([{ name: 'a', parent: null, head: [0, 1, 0], tail: [0, 0, 0] }])
    const w = boneWorlds([b!]).get('a')!
    expect(w[13]! + w[5]! * b!.length).toBeCloseTo(0)
    expect(mirrorName('Hand.L')).toBe('Hand.R')
    expect(mirrorName('arm_r')).toBe('arm_l')
    expect(mirrorName('Spine')).toBeNull()
  })
})
