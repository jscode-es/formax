import { describe, expect, it } from 'vitest'
import { spriteFrameList } from '@/lib/render/sprite-frames'

describe('spriteFrameList', () => {
  it('walks the range with a step', () => {
    expect(spriteFrameList(1, 10, 3)).toEqual([1, 4, 7, 10])
  })
  it('handles a reversed range and a bad step', () => {
    expect(spriteFrameList(5, 2, 0)).toEqual([2, 3, 4, 5])
  })
  it('caps the frame count', () => {
    expect(spriteFrameList(1, 1000, 1, 8)).toHaveLength(8)
  })
})
