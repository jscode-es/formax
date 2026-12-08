import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/notify/toast', () => ({ toast: { info: () => undefined } }))
import { MULTIVIEW_MODEL, planTabChange, resetMultiviewMemory, selectInputTab } from '@/lib/ai/multiview-switch'
import { getProvider } from '@/ai/providers/registry'
import { useAiStore } from '@/stores/ai-store'
import { useOptionsStore } from '@/stores/options-store'

const shape = () => useOptionsStore.getState().values['ai.aiShapeModel']

describe('multiview tab switches the model', () => {
  beforeEach(() => {
    useOptionsStore.setState({ values: {} })
    useAiStore.getState().setTab('single')
    resetMultiviewMemory()
  })

  it('the multiview model really takes several views', () => {
    expect(getProvider(MULTIVIEW_MODEL).capabilities.multiview).toBe(true)
  })

  it('switches to the multiview model and back to the previous one', () => {
    useOptionsStore.getState().setValue('ai.aiShapeModel', 'triposg')
    selectInputTab('multiview')
    expect(shape()).toBe(MULTIVIEW_MODEL)
    expect(useAiStore.getState().tab).toBe('multiview')
    selectInputTab('single')
    expect(shape()).toBe('triposg')
    expect(useAiStore.getState().tab).toBe('single')
  })

  it('uses the default model when none was chosen', () => {
    selectInputTab('multiview')
    expect(shape()).toBe(MULTIVIEW_MODEL)
    selectInputTab('text')
    expect(shape()).toBe('hunyuan3d')
  })

  it('keeps a model that already supports multiview, and restores nothing', () => {
    useOptionsStore.getState().setValue('ai.aiShapeModel', 'tripo')
    selectInputTab('multiview')
    selectInputTab('single')
    expect(shape()).toBe('tripo')
  })

  it('a model picked by hand in between wins', () => {
    selectInputTab('multiview')
    useOptionsStore.getState().setValue('ai.aiShapeModel', 'meshy')
    selectInputTab('single')
    expect(shape()).toBe('meshy')
  })

  it('clicking multiview twice keeps the memory', () => {
    const first = planTabChange('multiview', 'hunyuan3d', null)
    const again = planTabChange('multiview', MULTIVIEW_MODEL, first.memory)
    expect(again.model).toBeNull()
    expect(planTabChange('batch', MULTIVIEW_MODEL, again.memory).model).toBe('hunyuan3d')
  })
})
