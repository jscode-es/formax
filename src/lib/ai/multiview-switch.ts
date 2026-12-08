/**
 * The "Multiview" tab is always clickable. With a model that cannot take several views it
 * switches to the model made for them (MULTIVIEW_MODEL) and remembers the previous one; going
 * back to another tab (text, one view, batch) restores it. If the user picks a model by hand in
 * between, that choice wins and nothing is restored.
 */
import { getProvider, type AiProviderId } from '@/ai/providers/registry'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useAiStore, type AiInputTab } from '@/stores/ai-store'
import { useOptionsStore } from '@/stores/options-store'

const SHAPE_KEY = 'ai.aiShapeModel'
const DEFAULT_SHAPE = 'hunyuan3d'

/** Ideal model for several views: local TRELLIS (multi-image conditioning, no cloud needed). */
export const MULTIVIEW_MODEL: AiProviderId = 'trellis'

/** Model chosen before the automatic switch, and the one switched to. */
export interface MultiviewMemory {
  previous: string
  switchedTo: string
}

/**
 * Pure decision: which model to select (if any) when `tab` is clicked with `current` selected.
 * Returns the model to set (null = leave it) and the memory to keep.
 */
export function planTabChange(tab: AiInputTab, current: string, memory: MultiviewMemory | null): { model: string | null; memory: MultiviewMemory | null } {
  if (tab === 'multiview') {
    if (getProvider(current).capabilities.multiview) return { model: null, memory: current === memory?.switchedTo ? memory : null }
    return { model: MULTIVIEW_MODEL, memory: { previous: current, switchedTo: MULTIVIEW_MODEL } }
  }
  // Back to another tab: restore only if the model is still the one we switched to.
  if (memory && current === memory.switchedTo) return { model: memory.previous, memory: null }
  return { model: null, memory: null }
}

let memory: MultiviewMemory | null = null

/** Click on an input tab of the AI workspace: selects the tab and switches the model if needed. */
export function selectInputTab(tab: AiInputTab): void {
  const options = useOptionsStore.getState()
  const current = (options.values[SHAPE_KEY] as string | undefined) ?? DEFAULT_SHAPE
  const plan = planTabChange(tab, current, memory)
  memory = plan.memory
  if (plan.model && plan.model !== current) {
    options.setValue(SHAPE_KEY, plan.model)
    const key = tab === 'multiview' ? 'ai.multiviewSwitched' : 'ai.multiviewRestored'
    toast.info(i18n.t(key, { name: getProvider(plan.model).name }))
  }
  useAiStore.getState().setTab(tab)
}

/** Tests only. */
export function resetMultiviewMemory(): void {
  memory = null
}
