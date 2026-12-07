/**
 * Required AI models (CDN manifest, `required: true`; ADR 0030). At startup the app asks which
 * of them are missing or behind on this machine and downloads them as background jobs, one after
 * another. Only those: every other model is installed when the user asks for it.
 *
 * Until a required model is in place, the feature that needs it answers "install it first" (the
 * same message as any missing model) and the rest of the app works as usual. With no connection
 * the list comes back empty and nothing is said.
 */
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useAiStore } from '@/stores/ai-store'
import { checkAiHealth, installAiModel } from './generate'

let running = false

export async function checkRequiredModels(): Promise<void> {
  const api = window.formax
  if (!api?.ai.models.required || running) return
  running = true
  try {
    const pending = await api.ai.models.required().catch(() => [])
    if (!pending.length) return
    await checkAiHealth()
    const models = useAiStore.getState().models
    const named = pending.map((p) => ({ ...p, name: models.find((m) => m.info.id === p.id)?.info.name ?? p.id }))
    toast.info(i18n.t('aiModels.requiredDownloading', { names: named.map((p) => p.name).join(', ') }), { duration: 12000 })
    for (const p of named) {
      // An update of a model that is already installed: its license was accepted back then.
      // A first install of a model with license restrictions still asks, as it always does.
      await installAiModel(p.id, p.name, { licenseAccepted: p.action === 'update' })
    }
  } finally {
    running = false
  }
}
