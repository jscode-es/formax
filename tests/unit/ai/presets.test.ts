import { describe, expect, it } from 'vitest'
import { AI_PRESETS, AI_PRESET_IDS, applyAiPreset } from '@/lib/ai/presets'
import { useOptionsStore } from '@/stores/options-store'
import { aiOptions } from '@/workspaces/ai/options'

describe('AI presets', () => {
  const fields = new Map(aiOptions.sections.flatMap((s) => s.fields).map((f) => [f.id, f]))

  it('only set existing AI options, with values those options accept', () => {
    for (const id of AI_PRESET_IDS) {
      for (const [key, value] of Object.entries(AI_PRESETS[id])) {
        const field = fields.get(key)
        expect(field).toBeDefined()
        if (field?.type === 'select') expect(field.choices.map((c) => c.value)).toContain(value)
        if (field?.type === 'number') {
          expect(typeof value).toBe('number')
          if (field.min !== undefined) expect(value as number).toBeGreaterThanOrEqual(field.min)
          if (field.max !== undefined) expect(value as number).toBeLessThanOrEqual(field.max)
        }
      }
    }
  })

  it('balanced matches the defaults of the AI options', () => {
    for (const [key, value] of Object.entries(AI_PRESETS.balanced)) {
      const field = fields.get(key) as { default?: unknown } | undefined
      expect(field?.default).toBe(value)
    }
  })

  it('writes the values into the options store', () => {
    applyAiPreset('quality')
    expect(useOptionsStore.getState().values['ai.octree']).toBe('512')
    expect(useOptionsStore.getState().values['ai.steps']).toBe(50)
  })
})
