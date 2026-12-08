import { describe, expect, it } from 'vitest'
import { DEFAULT_STYLE_STRENGTH, MAX_PROMPT_CHARS, composeNegative, styleImageBytes, styleStrength, composePrompt, createStyle, heightScale, planBatch, planImageBatch, rowGap } from '@/core/ai/style'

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

describe('planImageBatch', () => {
  it('names each piece after its file and gives it its own seed', () => {
    const items = planImageBatch(['old_chair.png', 'lamp-post.jpeg', '.png'], null, 10)
    expect(items.map((i) => i.description)).toEqual(['old chair', 'lamp post', '#3'])
    expect(items.map((i) => i.seed)).toEqual([10, 11, 12])
    expect(items.every((i) => i.height === null)).toBe(true)
  })
  it('uses the style: fixed seed and common height', () => {
    const style = { ...createStyle('s', 'Style', 'now'), seedMode: 'fixed' as const, seed: 7, height: 1.5 }
    const items = planImageBatch(['a.png', 'b.png'], style, 0)
    expect(items.map((i) => i.seed)).toEqual([7, 7])
    expect(items.map((i) => i.height)).toEqual([1.5, 1.5])
  })

  it('reads the style image back as bytes, and only from an image data URL', () => {
    const png = 'data:image/png;base64,' + btoa(String.fromCharCode(137, 80, 78, 71))
    expect(styleImageBytes({ ...asian, styleImage: png })).toEqual({ mime: 'image/png', data: new Uint8Array([137, 80, 78, 71]) })
    expect(styleImageBytes(asian)).toBeNull()
    expect(styleImageBytes(null)).toBeNull()
    expect(styleImageBytes({ ...asian, styleImage: 'data:text/html;base64,PGI+' })).toBeNull()
    expect(styleImageBytes({ ...asian, styleImage: 'https://example.com/a.png' })).toBeNull()
  })

  it('clamps the style strength and defaults it', () => {
    expect(styleStrength(asian)).toBe(DEFAULT_STYLE_STRENGTH)
    expect(styleStrength({ ...asian, styleStrength: 3 })).toBe(1)
    expect(styleStrength({ ...asian, styleStrength: -1 })).toBe(0)
  })
})
