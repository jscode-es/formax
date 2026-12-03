/** Managed local AI models (downloaded and run by the app). */
export type ManagedModelId = 'hunyuan3d-2mini' | 'trellis-image-large'

export interface ManagedModelInfo {
  id: ManagedModelId
  provider: 'hunyuan3d' | 'trellis'
  name: string
  /** Approximate disk usage after install (GB): runtime + dependencies + weights. */
  diskGb: number
  /** Minimum NVIDIA VRAM (GB). */
  vramGb: number
  /** Shown as experimental (install may need build tools on some systems). */
  experimental: boolean
}

/** outdated = installed with an older recipe: needs an update (reuses downloads) before running. */
export type ModelState = 'not-installed' | 'installing' | 'installed' | 'outdated' | 'error'

export interface ModelStatus {
  id: ManagedModelId
  state: ModelState
  /** Running engine port (when started). */
  running: boolean
  error?: string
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
}
