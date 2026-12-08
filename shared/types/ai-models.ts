import type { Compatibility, ModelRequirements } from '../ai/compatibility'
import type { TransferProgress } from '../cdn/transfer'

/** Managed local AI models (downloaded and run by the app). */
export type ManagedModelId = 'hunyuan3d-2mini' | 'trellis-image-large' | 'hunyuan3d-2paint' | 'triposg' | 'trellis2-texture' | 'z-image-turbo' | 'sdxl-image' | 'rtmw3d-pose'

/** Models that draw images from a description (image studio, references for text → 3D and texturing). */
export type ImageModelId = 'z-image-turbo' | 'sdxl-image' | 'hunyuan3d-2mini'
export const IMAGE_MODEL_IDS: readonly ImageModelId[] = ['z-image-turbo', 'sdxl-image', 'hunyuan3d-2mini']

export interface ManagedModelInfo {
  id: ManagedModelId
  /** Provider it powers; texture models texture existing meshes; image models draw pictures; pose models read motion from video. */
  provider: 'hunyuan3d' | 'trellis' | 'hunyuan3d-paint' | 'triposg' | 'trellis2-paint' | 'image' | 'pose'
  task: 'shape' | 'texture' | 'image' | 'pose'
  /** ForMax alias, shown everywhere in the app (shared/ai/model-names.ts). */
  name: string
  /** The model it is built on and its publisher (license details and credits). */
  upstream: string
  /** Approximate disk usage after install (GB): runtime + dependencies + weights. */
  diskGb: number
  /** Minimum NVIDIA VRAM (GB). */
  vramGb: number
  /** Shown as experimental (install may need build tools on some systems). */
  experimental: boolean
  /** Hardware requirements, evaluated against the user's machine. */
  requirements: ModelRequirements
  /** License and the restrictions the user must accept before installing. */
  license: ModelLicense
  /** Some weights are gated on Hugging Face: the user accepts their license and saves a token. */
  hfGated?: { repo: string }
}

/**
 * License restrictions that matter for the user (docs/legal/licensing.md):
 * territorial = the license excludes some territories (Tencent Hunyuan: EU, UK and South Korea);
 * nonCommercialDependency = a dependency the recipe installs is non-commercial only.
 */
export type LicenseRestriction = 'territorial' | 'nonCommercialDependency'

export interface ModelLicense {
  /** License of the model weights and code, as published. */
  name: string
  url: string
  restrictions: LicenseRestriction[]
}

/** A managed model as listed for the UI. */
export interface ManagedModelEntry {
  info: ManagedModelInfo
  status: ModelStatus
  /** Compatibility with this machine (PyTorch build, warnings, blockers). */
  compat: Compatibility
}

/** outdated = installed with an older recipe: needs an update (reuses downloads) before running. */
export type ModelState = 'not-installed' | 'installing' | 'installed' | 'outdated' | 'error'

export interface ModelStatus {
  id: ManagedModelId
  state: ModelState
  /** Running engine port (when started). */
  running: boolean
  error?: string
  /** Newer model files on the CDN (the model still runs with the ones it has). */
  update?: { version: string; bytes: number; required: boolean }
}

export interface ModelInstallProgress {
  id: ManagedModelId
  /** i18n key of the current step. */
  stepKey: string
  step: number
  steps: number
  /** 0..1 within the step, or null. */
  progress: number | null
  /** Last line of tool output, for the details view. */
  log?: string
  /** Download in progress: bytes, speed and time left. */
  download?: TransferProgress
}

/** A model the CDN manifest marks as required and that is missing or behind on this machine. */
export interface RequiredModelInfo {
  id: ManagedModelId
  /** install = not installed (or installed with an older recipe); update = only its files are behind. */
  action: 'install' | 'update'
  /** Bytes the CDN will send. */
  bytes: number
}
