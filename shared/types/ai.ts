/** Shared AI generation types (renderer ⇄ main). */
export type LocalAiProviderId = 'hunyuan3d' | 'trellis'

export interface AiImageInput {
  /** Which view this image shows (multiview); "front" for single-image. */
  view: 'front' | 'back' | 'left' | 'right' | 'top'
  mime: string
  data: Uint8Array
}

export interface AiGenerateParams {
  seed: number
  steps: number
  guidance: number
  octreeResolution: number
  texture: boolean
  faceCount: number
  textureSize: number
}

export interface AiGenerateRequest {
  jobId: string
  provider: LocalAiProviderId
  mode: 'single' | 'multiview' | 'text'
  images: AiImageInput[]
  prompt?: string
  params: AiGenerateParams
}

export interface AiProgress {
  jobId: string
  /** 0..1, or null when indeterminate. */
  progress: number | null
  stageKey: string
}

/** Generation request after the main process resolved the engine URL. */
export interface AiEngineRequest extends AiGenerateRequest {
  baseUrl: string
}
