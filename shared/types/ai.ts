import type { RemoteAiProviderId, RemoteTextureProviderId } from '../ai/remote-providers'
import type { ImageModelId } from './ai-models'

/** Shared AI generation types (renderer ⇄ main). */
export type LocalAiProviderId = 'hunyuan3d' | 'trellis' | 'triposg'
export type { RemoteAiProviderId, StoredKeyId } from '../ai/remote-providers'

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
  provider: LocalAiProviderId | RemoteAiProviderId
  mode: 'single' | 'multiview' | 'text'
  images: AiImageInput[]
  prompt?: string
  /** Things to avoid (a style's) for text → 3D, added to the image model's negative prompt. */
  negative?: string
  params: AiGenerateParams
}

export interface AiProgress {
  jobId: string
  /** 0..1, or null when indeterminate. */
  progress: number | null
  stageKey: string
}

/** Draws an image from a description with a local image model (ADR 0034). */
/** Motion from video (B12.3): body joints per frame of a video file, read by ForMax Motion. */
export interface AiPoseRequest {
  jobId: string
  /** Absolute path of the video the user picked. */
  video: string
  /** Longest stretch read from the start of the video, in seconds. */
  maxSeconds?: number
}

export interface AiImageRequest {
  jobId: string
  /** Model that draws it (default: ForMax Shape Medium's HunyuanDiT, the one installed first). */
  model?: ImageModelId
  prompt: string
  /** Things to avoid (a style's), added to the model's own negative prompt. */
  negative?: string
  seed: number
  /** Side of the square image in pixels (multiple of 64; models that cannot change it ignore it). */
  size?: number
  /** Look to borrow (a style's image, B6.7); only ForMax Image Lite reads it, the others ignore it. */
  styleImage?: { mime: string; data: Uint8Array }
  /** How much of the style image's look to take, 0..1 (default 0.6). */
  styleStrength?: number
}

/** Texture an existing mesh with AI (B6.3): the mesh travels as GLB, the result comes back textured. */
export interface AiTextureRequest {
  jobId: string
  /** GLB of the mesh to texture (geometry in object space). */
  mesh: Uint8Array
  /** Reference image for the look (required by the local engine). */
  image?: { mime: string; data: Uint8Array }
  /** Description of the look, when there is no image (cloud services only). */
  prompt?: string
  /** A cloud service instead of the local Hunyuan3D-2 Paint (ADR 0023). */
  provider?: RemoteTextureProviderId
  /** Local painter (default Hunyuan3D-2 Paint); TRELLIS.2 paints PBR (B6.8). */
  model?: 'hunyuan3d-2paint' | 'trellis2-texture'
  params: { seed: number; textureSize: number; delight: boolean; resolution?: number }
}
