import { describe, expect, it } from 'vitest'
import { MAX_PROMPT_CHARS, composeNegative, composePrompt, createStyle, heightScale, planBatch, rowGap } from '@/core/ai/style'

const asian = { ...createStyle('s1', 'Asiático', '2026-12-05'), prompt: 'japanese temple style, red lacquer, stylized', negative: 'modern, plastic' }

describe('AI styles', () => {
  it('adds the style after the description and caps the length', () => {
    expect(composePrompt(' a bench ', asian)).toBe('a bench, japanese temple style, red lacquer, stylized')
    expect(composePrompt('a bench', null)).toBe('a bench')
    expect(composePrompt('x'.repeat(500), asian)).toHaveLength(MAX_PROMPT_CHARS)
  })

  it('gives the negative prompt only when there is one', () => {
    expect(composeNegative(asian)).toBe('modern, plastic')
    expect(composeNegative(null)).toBeUndefined()
    expect(composeNegative({ ...asian, negative: '  ' })).toBeUndefined()
  })

  it('plans a batch from lines, variants and per-piece heights', () => {
    const items = planBatch('bench\n\n lantern | 1,5 m \ntorii gate|4', 1, { ...asian, height: 2 }, 7)
    expect(items.map((i) => i.description)).toEqual(['bench', 'lantern', 'torii gate'])
    expect(items.map((i) => i.height)).toEqual([2, 1.5, 4])
    // Fixed seed: every line starts from the style's seed.
    expect(items.map((i) => i.seed)).toEqual([42, 42, 42])
  })

  it('never repeats a seed among variants, and varies by piece in "vary" mode', () => {
    expect(planBatch('bench', 3, asian, 7).map((i) => i.seed)).toEqual([42, 43, 44])
    const vary = planBatch('a\nb', 2, { ...asian, seedMode: 'vary', seed: 10 }, 7)
    expect(vary.map((i) => i.seed)).toEqual([10, 11, 12, 13])
    // Without a style the panel seed is the base, one per piece.
    expect(planBatch('a\nb', 1, null, 7).map((i) => [i.seed, i.height])).toEqual([[7, null], [8, null]])
  })

  it('scales to a target height and spaces pieces', () => {
    expect(heightScale(0.5, 2)).toBe(4)
    expect(heightScale(0.5, null)).toBe(1)
    expect(heightScale(0, 2)).toBe(1)
    expect(rowGap(0.4, 0.2)).toBe(0.2)
    expect(rowGap(4, 1)).toBe(1)
  })
})
