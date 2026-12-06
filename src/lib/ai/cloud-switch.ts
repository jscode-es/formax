/**
 * Paid cloud models on/off (Settings › AI and AI › Manage models). Off: Tripo, Meshy and Rodin
 * cannot be chosen and nothing (buttons, assistant, agents, art director) can call them; the API
 * keys stay saved. Turning it off moves a cloud choice to the local default and remembers it, so
 * turning it back on restores it (for this session: the AI options are not saved to disk).
 */
import { AI_PROVIDERS } from '@/ai/providers/registry'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useOptionsStore } from '@/stores/options-store'
import { useSettingsStore } from '@/stores/settings-store'
import { aiOptions } from '@/workspaces/ai/options'
import { isRemoteTextureProvider } from '@shared/ai/remote-providers'

const SHAPE_KEY = 'ai.aiShapeModel'
const TEXTURE_KEY = 'ai.aiTextureModel'

/** Paid choices (cloud services) of the AI model selectors. */
export function isPaidModel(id: string): boolean {
  return isRemoteTextureProvider(id) || AI_PROVIDERS.some((p) => p.id === id && p.kind === 'remote')
}

export function cloudAiEnabled(): boolean {
  return useSettingsStore.getState().values.cloudAiEnabled
}

/** Default of an AI option (the local model each selector starts with). */
function defaultOf(fieldId: string): string {
  const field = aiOptions.sections.flatMap((s) => s.fields).find((f) => f.id === fieldId)
  return field && field.type === 'select' ? field.default : ''
}

/** Cloud choices replaced when the switch was turned off, to restore them when it is turned on. */
let replaced: Partial<Record<typeof SHAPE_KEY | typeof TEXTURE_KEY, string>> = {}

/** Turns paid models on or off; off also moves any cloud choice to the local default. */
export function setCloudAiEnabled(on: boolean, notify = true): void {
  useSettingsStore.getState().set('cloudAiEnabled', on)
  const options = useOptionsStore.getState()
  if (!on) {
    const moved: string[] = []
    for (const key of [SHAPE_KEY, TEXTURE_KEY] as const) {
      const current = (options.values[key] as string | undefined) ?? defaultOf(key.slice(3))
      if (!isPaidModel(current)) continue
      replaced[key] = current
      options.setValue(key, defaultOf(key.slice(3)))
      moved.push(AI_PROVIDERS.find((p) => p.id === current)?.name ?? current)
    }
    if (notify && moved.length) toast.info(i18n.t('ai.cloud.switchedToLocal', { names: moved.join(', ') }))
    return
  }
  for (const [key, value] of Object.entries(replaced)) if (value) options.setValue(key, value)
  replaced = {}
}
