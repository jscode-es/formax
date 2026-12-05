/**
 * AI › Presets: named sets of generation settings (shape and texture steps, octree, atlas), so the
 * user does not have to know what each number does. Applied to the AI options; they stay editable.
 * Pure data plus one function that writes the options.
 */
import { useOptionsStore } from '@/stores/options-store'

export const AI_PRESET_IDS = ['fast', 'balanced', 'quality'] as const
export type AiPresetId = (typeof AI_PRESET_IDS)[number]

/** Values by option id of the AI workspace (`ai.<id>` in the options store). */
export const AI_PRESETS: Record<AiPresetId, Record<string, number | string>> = {
  // Fewer denoising steps and a coarser octree: quicker previews, less detail.
  fast: { steps: 15, guidance: 5, octree: '256', textureSteps: 8, atlasResolution: '1024' },
  // The defaults of the AI options.
  balanced: { steps: 30, guidance: 5, octree: '384', textureSteps: 15, atlasResolution: '1024' },
  // More steps, the finest octree and a larger texture atlas: more detail, slower and more memory.
  quality: { steps: 50, guidance: 5.5, octree: '512', textureSteps: 25, atlasResolution: '2048' },
}

export function applyAiPreset(id: AiPresetId): void {
  const { setValue } = useOptionsStore.getState()
  for (const [key, value] of Object.entries(AI_PRESETS[id])) setValue(`ai.${key}`, value)
}
