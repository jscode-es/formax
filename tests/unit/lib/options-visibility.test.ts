import { describe, expect, it } from 'vitest'
import { aiOptions } from '@/workspaces/ai/options'
import { isFieldShown } from '@/workspaces/options-visibility'

describe('option visibility', () => {
  const fields = aiOptions.sections.flatMap((s) => s.fields)
  const delight = fields.find((f) => f.id === 'delight')!

  it('shows the local painter options only with the local painter', () => {
    expect(isFieldShown(delight, fields, {}, 'ai')).toBe(true) // default: Hunyuan3D-2 Paint
    expect(isFieldShown(delight, fields, { 'ai.aiTextureModel': 'tripo' }, 'ai')).toBe(false)
    expect(isFieldShown(delight, fields, { 'ai.aiTextureModel': 'hunyuan3d-2paint' }, 'ai')).toBe(true)
  })

  it('always shows fields without a condition', () => {
    const plain = fields.find((f) => f.id === 'aiTextureModel')!
    expect(isFieldShown(plain, fields, { 'ai.aiTextureModel': 'meshy' }, 'ai')).toBe(true)
  })
})
