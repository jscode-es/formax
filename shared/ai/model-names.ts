/**
 * Names of the managed AI models (decision of the project owner, 2026-12-07). In the app each
 * model goes by a ForMax alias; the model it is built on stays visible where its license asks
 * for it: the license details of the model manager and the credits in Help > About.
 *
 * `cdnId` is the model's id in the CDN manifest and its folder there (models/<cdnId>/…). The
 * internal id (the key) never changes: installs on disk and saved options depend on it.
 */
import type { ManagedModelId } from '../types/ai-models'

export interface ModelNaming {
  /** Name shown everywhere in the app. */
  alias: string
  cdnId: string
  /** The model this is built on and who publishes it (credits and license details). */
  upstream: string
}

export const MODEL_NAMES: Record<ManagedModelId, ModelNaming> = {
  'hunyuan3d-2mini': { alias: 'ForMax Shape Medium', cdnId: 'shape-medium', upstream: 'Hunyuan3D-2 mini (Tencent)' },
  triposg: { alias: 'ForMax Shape Pro', cdnId: 'shape-pro', upstream: 'TripoSG (VAST-AI Research)' },
  'trellis-image-large': { alias: 'ForMax Shape Max', cdnId: 'shape-max', upstream: 'TRELLIS (Microsoft)' },
  'hunyuan3d-2paint': { alias: 'ForMax Paint Pro', cdnId: 'paint-pro', upstream: 'Hunyuan3D-2 Paint (Tencent)' },
  'trellis2-texture': { alias: 'ForMax Paint Max', cdnId: 'paint-max', upstream: 'TRELLIS.2 (Microsoft) + DINOv3 (Meta)' },
}

/** Notices some licenses require to be displayed as they are (DINOv3 License). */
export const MODEL_NOTICES = ['Built with DINOv3'] as const

/** Id of a model in the CDN manifest (unknown ids pass through). */
export const cdnModelId = (id: string): string => (MODEL_NAMES as Record<string, ModelNaming | undefined>)[id]?.cdnId ?? id
