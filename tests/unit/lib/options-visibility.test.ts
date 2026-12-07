import { describe, expect, it } from 'vitest'
import { aiOptions } from '@/workspaces/ai/options'
import { isFieldShown } from '@/workspaces/options-visibility'

describe('option visibility', () => {
  const fields = aiOptions.sections.flatMap((s) => s.fields)
  const delight = fields.find((f) => f.id === 'delight')!

  it('shows the options of a painter only with that painter', () => {
    // Default painter: TRELLIS.2 (its resolution shows, Hunyuan3D-2 Paint's delight does not).
    const trellisResolution = fields.find((f) => f.id === 'trellisResolution')!
    expect(isFieldShown(delight, fields, {}, 'ai')).toBe(false)
    expect(isFieldShown(trellisResolution, fields, {}, 'ai')).toBe(true)
    expect(isFieldShown(trellisResolution, fields, { 'ai.aiTextureModel': 'hunyuan3d-2paint' }, 'ai')).toBe(false)
    expect(isFieldShown(delight, fields, { 'ai.aiTextureModel': 'tripo' }, 'ai')).toBe(false)
    expect(isFieldShown(delight, fields, { 'ai.aiTextureModel': 'hunyuan3d-2paint' }, 'ai')).toBe(true)
  })

  it('always shows fields without a condition', () => {
    const plain = fields.find((f) => f.id === 'aiTextureModel')!
    expect(isFieldShown(plain, fields, { 'ai.aiTextureModel': 'meshy' }, 'ai')).toBe(true)
  })
})
