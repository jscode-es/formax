import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useAiStore, type AiTask } from '@/stores/ai-store'

/**
 * Runs an AI task unless another one is already in progress. Generating and texturing share the
 * GPU, so a second click (or the assistant, or a shortcut) would only queue a duplicate job that
 * competes for memory: it is refused with a notice instead.
 */
export async function exclusiveAiTask(task: AiTask, run: () => Promise<void>): Promise<void> {
  const ai = useAiStore.getState()
  if (ai.busy) return void toast.info(i18n.t(ai.busy === 'texture' ? 'ai.busyTexture' : 'ai.busyGenerate'))
  ai.setBusy(task)
  try {
    await run()
  } finally {
    useAiStore.getState().setBusy(null)
  }
}
