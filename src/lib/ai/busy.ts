import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useAiStore, type AiTask } from '@/stores/ai-store'

/** Why an AI task did not run: an i18n key (and its params), shown as a notice or sent to an agent. */
export type AiRefusal = { key: string; params?: Record<string, string | number> }

/**
 * Runs an AI task unless another one is already in progress. Generating and texturing share the
 * GPU, so a second click (or the assistant, or a shortcut) would only queue a duplicate job that
 * competes for memory: it is refused with a notice instead.
 */
export async function exclusiveAiTask(task: AiTask, run: () => Promise<void>): Promise<void> {
  const ai = useAiStore.getState()
  if (ai.busy) return void toast.info(i18n.t(ai.busy === 'texture' ? 'ai.busyTexture' : ai.busy === 'image' ? 'ai.busyImage' : 'ai.busyGenerate'))
  await tryExclusiveAiTask(task, run)
}

/** Same rule for callers that report the refusal themselves (agent tools): no notice. */
export async function tryExclusiveAiTask<T>(task: AiTask, run: () => Promise<T>): Promise<{ busy: AiTask } | { value: T }> {
  const ai = useAiStore.getState()
  if (ai.busy) return { busy: ai.busy }
  ai.setBusy(task)
  try {
    return { value: await run() }
  } finally {
    useAiStore.getState().setBusy(null)
  }
}
