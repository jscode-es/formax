import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/notify/toast', () => ({ toast: { info: () => undefined } }))
import { isPaidModel, setCloudAiEnabled } from '@/lib/ai/cloud-switch'
import { useOptionsStore } from '@/stores/options-store'
import { useSettingsStore } from '@/stores/settings-store'
import { aiOptions } from '@/workspaces/ai/options'

const shape = () => useOptionsStore.getState().values['ai.aiShapeModel']
const texture = () => useOptionsStore.getState().values['ai.aiTextureModel']

describe('paid cloud models switch', () => {
  beforeEach(() => {
    useOptionsStore.setState({ values: {} })
    useSettingsStore.getState().set('cloudAiEnabled', true)
  })

  it('knows which models are paid, and every paid choice in the selectors is marked', () => {
    expect(isPaidModel('tripo')).toBe(true)
    expect(isPaidModel('meshy')).toBe(true)
    expect(isPaidModel('triposg')).toBe(false)
    expect(isPaidModel('hunyuan3d-2paint')).toBe(false)
    for (const f of aiOptions.sections.flatMap((s) => s.fields)) {
      if (f.type !== 'select') continue
      for (const c of f.choices) expect(Boolean(c.paid)).toBe(isPaidModel(c.value) && ['aiShapeModel', 'aiTextureModel'].includes(f.id))
    }
  })

  it('turning off moves cloud choices to the local defaults and turning on restores them', () => {
    useOptionsStore.getState().setValue('ai.aiShapeModel', 'tripo')
    useOptionsStore.getState().setValue('ai.aiTextureModel', 'meshy')
    setCloudAiEnabled(false, false)
    expect(useSettingsStore.getState().values.cloudAiEnabled).toBe(false)
    expect(isPaidModel(String(shape()))).toBe(false)
    expect(texture()).toBe('trellis2-texture')
    setCloudAiEnabled(true, false)
    expect(shape()).toBe('tripo')
    expect(texture()).toBe('meshy')
  })

  it('leaves local choices alone', () => {
    useOptionsStore.getState().setValue('ai.aiShapeModel', 'triposg')
    setCloudAiEnabled(false, false)
    expect(shape()).toBe('triposg')
    setCloudAiEnabled(true, false)
    expect(shape()).toBe('triposg')
  })
})
