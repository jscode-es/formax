import { describe, expect, it } from 'vitest'
import { modelingPrompt, TURNAROUND_VIEWS } from '@/lib/ai/image-prompts'

describe('image studio prompts', () => {
  it('adds the framing that suits image → 3D to the idea, and the things to avoid', () => {
    const { prompt, negative } = modelingPrompt('  a wooden chest with iron corners. ', 'object')
    expect(prompt.startsWith('a wooden chest with iron corners, ')).toBe(true)
    expect(prompt).toContain('plain white background')
    expect(negative).toContain('cropped')
  })

  it('puts the active style between the idea and the framing, and its things to avoid at the end', () => {
    const { prompt, negative } = modelingPrompt('fox', 'turnaround', 'low poly, pastel colours', 'realistic')
    expect(prompt).toMatch(/^fox, low poly, pastel colours, character turnaround sheet/)
    expect(negative.endsWith('realistic')).toBe(true)
  })

  it('maps the three parts of a turnaround sheet to front, side and back', () => {
    expect([...TURNAROUND_VIEWS]).toEqual(['front', 'left', 'back'])
  })
})
