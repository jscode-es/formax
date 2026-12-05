import { describe, expect, it } from 'vitest'
import { improvePromptRequest, normalizeViews, orbitCamera, reviewPrompt, sheetLayout, type ReviewRequest } from '@/core/ai/art-director'

const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)

describe('orbitCamera', () => {
  it('puts the front camera on +Z and the right camera on +X', () => {
    const front = orbitCamera([0, 0, 0], 1, 35, 'front')
    expect(front[0]).toBeCloseTo(0)
    expect(front[1]).toBeCloseTo(0)
    expect(front[2]).toBeGreaterThan(0)
    const right = orbitCamera([0, 0, 0], 1, 35, 'right')
    expect(right[0]).toBeGreaterThan(0)
    expect(right[2]).toBeCloseTo(0)
  })

  it('fits the sphere: the same distance for every view, growing with the radius', () => {
    const c: [number, number, number] = [1, 2, 3]
    const d = dist(orbitCamera(c, 1, 35, 'front'), c)
    for (const v of ['back', 'left', 'top', 'three_quarter'] as const) expect(dist(orbitCamera(c, 1, 35, v), c)).toBeCloseTo(d)
    expect(d).toBeCloseTo(1.15 / Math.sin((17.5 * Math.PI) / 180))
    expect(dist(orbitCamera(c, 2, 35, 'front'), c)).toBeCloseTo(2 * d)
  })

  it('looks down from the top and survives a zero radius', () => {
    const top = orbitCamera([0, 0, 0], 1, 35, 'top')
    expect(top[1]).toBeGreaterThan(Math.abs(top[2]) * 10)
    expect(orbitCamera([0, 0, 0], 0, 35, 'front').every(Number.isFinite)).toBe(true)
  })
})

describe('sheetLayout and normalizeViews', () => {
  it('lays out wider than tall', () => {
    expect(sheetLayout(6)).toEqual({ cols: 3, rows: 2 })
    expect(sheetLayout(4)).toEqual({ cols: 3, rows: 2 })
    expect(sheetLayout(1)).toEqual({ cols: 1, rows: 1 })
    expect(sheetLayout(2)).toEqual({ cols: 2, rows: 1 })
  })

  it('keeps known views once, in order, and defaults to all six', () => {
    expect(normalizeViews(['top', 'front', 'top', 'nope'])).toEqual(['top', 'front'])
    expect(normalizeViews([])).toHaveLength(6)
    expect(normalizeViews(undefined)).toHaveLength(6)
  })
})

describe('reviewPrompt', () => {
  const base: ReviewRequest = { nodeId: 'n1', nodeName: 'Cofre "viejo"', prompt: 'a wooden chest', hasReference: true, attempts: 2, focus: 'all', canGenerate: true, canTexture: true }

  it('names the node, the description and the tools, with the round limit', () => {
    const p = reviewPrompt(base)
    expect(p).toContain('id n1')
    expect(p).toContain("Cofre 'viejo'")
    expect(p).toContain('a wooden chest')
    expect(p).toContain('get_ai_info')
    expect(p).toContain('render_views')
    expect(p).toContain('mode "both"')
    expect(p).toContain('generate_model')
    expect(p).toContain('texture_model')
    expect(p).toContain('at most 2 correction rounds')
  })

  it('review only: forbids changes and offers no correction tools', () => {
    const p = reviewPrompt({ ...base, attempts: 0 })
    expect(p).toContain('Do NOT change the scene')
    expect(p).not.toContain('generate_model')
  })

  it('follows the focus and what is installed, and caps the rounds', () => {
    const shape = reviewPrompt({ ...base, focus: 'shape', canGenerate: false, attempts: 9 })
    expect(shape).toContain('mode "clay"')
    expect(shape).not.toContain('texture_model')
    expect(shape).toContain('do not regenerate')
    expect(shape).toContain('at most 3 correction rounds')
    const texture = reviewPrompt({ ...base, focus: 'texture', canTexture: false })
    expect(texture).toContain('mode "textured"')
    expect(texture).toContain('do not retexture')
    expect(texture).not.toContain('replace_id')
  })

  it('without a description asks for a clean asset', () => {
    expect(reviewPrompt({ ...base, prompt: null, hasReference: false })).toContain('no stored description')
  })
})

describe('improvePromptRequest', () => {
  it('asks for one sentence and the tool, mentioning the style only when there is one', () => {
    const p = improvePromptRequest(' a "cute" lamp ', 'low poly')
    expect(p).toContain("a 'cute' lamp")
    expect(p).toContain('set_generation_prompt')
    expect(p).toContain('low poly')
    expect(improvePromptRequest('lamp', null)).not.toContain('project style')
  })
})
