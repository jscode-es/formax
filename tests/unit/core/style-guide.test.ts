import { describe, expect, it } from 'vitest'
import { improvePromptRequest, reviewPrompt } from '@/core/ai/art-director'
import { guideToPrompt } from '@/core/ai/style'

const GUIDE = `# Laia - Game

## Art direction

- **Stylized** low poly, chunky silhouettes, [hand-painted](https://x.y) textures.
- Warm palette: ochre, teal and cream.

## Avoid
Realism.`

describe('style guide', () => {
  it('takes a short style text from the first paragraph, without Markdown', () => {
    expect(guideToPrompt(GUIDE)).toBe('Stylized low poly, chunky silhouettes, hand-painted textures. Warm palette: ochre, teal and cream.')
  })

  it('cuts at a word within the limit', () => {
    const out = guideToPrompt('alpha beta gamma delta epsilon zeta eta theta', 20)
    expect(out.length).toBeLessThanOrEqual(20)
    expect(out).toBe('alpha beta gamma')
  })

  it('is given in full to the agents (improve description and review)', () => {
    expect(improvePromptRequest('a lantern', 'low poly', GUIDE)).toContain('Warm palette')
    const review = reviewPrompt({ nodeId: 'n1', nodeName: 'Lantern', prompt: null, hasReference: false, attempts: 0, focus: 'all', canGenerate: false, canTexture: false, styleGuide: GUIDE })
    expect(review).toContain("project's style guide")
    expect(review).toContain('Realism.')
    expect(reviewPrompt({ nodeId: 'n1', nodeName: 'Lantern', prompt: null, hasReference: false, attempts: 0, focus: 'all', canGenerate: false, canTexture: false })).not.toContain('style guide')
  })
})
