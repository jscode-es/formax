import type { RemoteAiProviderId, RemoteTextureProviderId } from '../ai/remote-providers'
import type { ImageModelId } from './ai-models'

/** Shared AI generation types (renderer ⇄ main). */
export type LocalAiProviderId = 'hunyuan3d' | 'hunyuan3d21' | 'trellis' | 'trellis2' | 'triposg'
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
  /**
   * Fast mode (FlashVDM, ADR 0043): ForMax Shape Medium uses its turbo (distilled) weights with the
   * FlashVDM decoder and 5 steps; other models ignore it.
   */
  fast?: boolean
  /** Output resolution of ForMax Shape Max 2 (TRELLIS.2, ADR 0046): 512, 1024 or 1536 (cascades); others ignore it. */
  resolution?: 512 | 1024 | 1536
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

/**
 * Parts with AI (ForMax Parts = Hunyuan3D-Part, ADR 0045): "segment" (P3-SAM) labels every triangle
 * of the mesh with a part; "complete" (X-Part) generates every part as a new closed mesh.
 */
export interface AiPartsRequest {
  jobId: string
  mode: 'segment' | 'complete'
  /** GLB of the mesh (geometry in object space, modifiers applied). */
  mesh: Uint8Array
  params: { seed: number; /** X-Part's surface grid (256–512). */ octreeResolution?: number }
}

/** Motion from text (ForMax Motion Text = HY-Motion 1.0 Lite, ADR 0045). */
export interface AiMotionRequest {
  jobId: string
  /** What the person does, in English or Spanish (the model reads English best). */
  prompt: string
  seconds: number
  seed: number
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
