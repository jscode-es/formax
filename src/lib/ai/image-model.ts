/**
 * Which local model draws images (ADR 0034): the one chosen in AI › Image, or with "auto" the best
 * one installed — ForMax Image Pro, then Image Lite, then ForMax Shape Medium's HunyuanDiT.
 */
import { IMAGE_MODEL_IDS, type ImageModelId, type ManagedModelEntry } from '@shared/types/ai-models'
import { useAiStore } from '@/stores/ai-store'
import { useOptionsStore } from '@/stores/options-store'

export type ImageModelChoice = ImageModelId | 'auto'
export const IMAGE_MODEL_OPTION = 'ai.aiImageModel'

/** Pure: the model a choice resolves to, given what is installed. */
export function pickImageModel(choice: string | undefined, installed: ReadonlySet<string>, wantsStyleImage = false): ImageModelId {
  if (choice && (IMAGE_MODEL_IDS as readonly string[]).includes(choice)) return choice as ImageModelId
  // "auto" with a style image: the one model that reads it, when it is installed (ADR 0041).
  if (wantsStyleImage && installed.has(STYLE_IMAGE_MODEL)) return STYLE_IMAGE_MODEL
  return IMAGE_MODEL_IDS.find((id) => installed.has(id)) ?? 'hunyuan3d-2mini'
}

/** The image model that can borrow the look of a style image (IP-Adapter, ADR 0041). */
export const STYLE_IMAGE_MODEL: ImageModelId = 'sdxl-image'

export const installedIds = (models: readonly ManagedModelEntry[]): Set<string> => new Set(models.filter((m) => m.status.state === 'installed').map((m) => m.info.id))

/** The model the next image is drawn with. */
export function currentImageModel(models: readonly ManagedModelEntry[] = useAiStore.getState().models, wantsStyleImage = false): ImageModelId {
  return pickImageModel(useOptionsStore.getState().values[IMAGE_MODEL_OPTION] as string | undefined, installedIds(models), wantsStyleImage)
}
