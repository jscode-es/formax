import type { GpuInfo, HardwareProfile } from '../types/system'

/**
 * Hardware-agnostic model compatibility. ForMax runs on any OS / CPU / GPU / RAM:
 * the app evaluates each local model against the detected hardware, picks the
 * matching PyTorch build and explains limitations before anything is installed.
 * Pure (no Node / Electron): tested with synthetic profiles.
 */
export type TorchBackend = 'cuda' | 'rocm' | 'mps' | 'cpu'

export interface TorchVariant {
  backend: TorchBackend
  /** pip index for torch; null = default PyPI (macOS builds include MPS). */
  index: string | null
  /** Stable id stored with the install (a different variant = reinstall torch). */
  id: string
}

export interface ModelRequirements {
  /** Backends the model can run on, best first. */
  backends: TorchBackend[]
  /** Backends that work but are slow or not officially supported. */
  experimentalBackends?: TorchBackend[]
  platforms: string[]
  experimentalPlatforms?: string[]
  /** Minimum dedicated VRAM for cuda/rocm, or unified memory for mps (MB). */
  minGpuMemoryMb: number
  /**
   * The model spreads its layers over every NVIDIA GPU (device_map "auto"), so their VRAM adds up
   * against minGpuMemoryMb (ForMax Image Max: 80B parameters over several cards).
   */
  multiGpu?: boolean
  minRamMb: number
  diskMb: number
  /** Native extensions are compiled on install: needs a C++ compiler and/or the CUDA Toolkit. */
  needsToolchain?: { cxx: boolean; nvcc: boolean }
}

export type CompatLevel = 'ok' | 'limited' | 'unsupported'

export interface CompatIssue {
  /** i18n key under aiModels.compat.* */
  key: string
  severity: 'warn' | 'block'
  params?: Record<string, string | number>
}

export interface Compatibility {
  level: CompatLevel
  variant: TorchVariant | null
  /** GPU the model would use (null = CPU). */
  gpu: GpuInfo | null
  issues: CompatIssue[]
}

const TORCH = 'https://download.pytorch.org/whl/'
/** Current CUDA builds cover Turing (7.5) to Blackwell (12.0); older cards need the previous CUDA line. */
const CUDA_MODERN_MIN_CC = 7.5
const CUDA_LEGACY_MIN_CC = 5.0

const gb = (mb: number) => Math.round((mb / 1024) * 10) / 10

/** Best GPU for compute: the NVIDIA card with most VRAM, then others. */
export function primaryGpu(profile: HardwareProfile): GpuInfo | null {
  const order = (g: GpuInfo) => ({ nvidia: 0, amd: 1, apple: 2, intel: 3, other: 4 })[g.vendor]
  return [...profile.gpus].sort((a, b) => order(a) - order(b) || (b.vramMb ?? 0) - (a.vramMb ?? 0))[0] ?? null
}

/** VRAM of all NVIDIA GPUs together (MB); null when any of them does not report it. */
export function totalNvidiaVram(profile: HardwareProfile): number | null {
  const cards = profile.gpus.filter((g) => g.vendor === 'nvidia')
  if (!cards.length || cards.some((g) => g.vramMb == null)) return null
  return cards.reduce((sum, g) => sum + (g.vramMb ?? 0), 0)
}

/** The PyTorch build this machine should use (independent of any model). */
export function pickTorchVariant(profile: HardwareProfile): { variant: TorchVariant; gpu: GpuInfo | null; issues: CompatIssue[] } {
  const { platform, arch } = profile.os
  const issues: CompatIssue[] = []
  const nvidia = profile.gpus.filter((g) => g.vendor === 'nvidia').sort((a, b) => (b.vramMb ?? 0) - (a.vramMb ?? 0))[0]
  if (nvidia && platform !== 'darwin') {
    const cc = nvidia.computeCapability
    if (cc == null || cc >= CUDA_MODERN_MIN_CC) return { variant: { backend: 'cuda', index: `${TORCH}cu128`, id: 'cu128' }, gpu: nvidia, issues }
    if (cc >= CUDA_LEGACY_MIN_CC) return { variant: { backend: 'cuda', index: `${TORCH}cu126`, id: 'cu126' }, gpu: nvidia, issues }
    issues.push({ key: 'gpuTooOld', severity: 'warn', params: { gpu: nvidia.name } })
  }
  if (platform === 'darwin') {
    if (arch === 'arm64') {
      const apple = profile.gpus.find((g) => g.vendor === 'apple') ?? { vendor: 'apple' as const, name: 'Apple Silicon', vramMb: null, computeCapability: null, driver: null }
      return { variant: { backend: 'mps', index: null, id: 'mps' }, gpu: apple, issues }
    }
    return { variant: { backend: 'cpu', index: null, id: 'cpu' }, gpu: null, issues }
  }
  const amd = profile.gpus.find((g) => g.vendor === 'amd')
  if (amd && platform === 'linux') return { variant: { backend: 'rocm', index: `${TORCH}rocm6.3`, id: 'rocm6.3' }, gpu: amd, issues }
  if (amd) issues.push({ key: 'amdWindows', severity: 'warn', params: { gpu: amd.name } })
  return { variant: { backend: 'cpu', index: `${TORCH}cpu`, id: 'cpu' }, gpu: null, issues }
}

export function evaluateModel(profile: HardwareProfile, req: ModelRequirements): Compatibility {
  const issues: CompatIssue[] = []
  const block = (key: string, params?: CompatIssue['params']) => issues.push({ key, severity: 'block', ...(params ? { params } : {}) })
  const warn = (key: string, params?: CompatIssue['params']) => issues.push({ key, severity: 'warn', ...(params ? { params } : {}) })

  if (!req.platforms.includes(profile.os.platform)) block('platform', { os: profile.os.platform })
  else if (req.experimentalPlatforms?.includes(profile.os.platform)) warn('experimentalPlatform', { os: profile.os.platform })

  const picked = pickTorchVariant(profile)
  let { variant, gpu } = picked
  issues.push(...picked.issues)

  // Fall back to CPU when the model cannot use this GPU backend.
  if (!req.backends.includes(variant.backend)) {
    if (req.backends.includes('cpu') && variant.backend !== 'cpu') {
      warn('backendFallback', { backend: variant.backend })
      variant = { backend: 'cpu', index: profile.os.platform === 'darwin' ? null : `${TORCH}cpu`, id: 'cpu' }
      gpu = null
    } else if (!req.backends.includes('cpu')) {
      block(variant.backend === 'cpu' ? 'needsGpu' : 'backendUnsupported', { backend: variant.backend, needs: req.backends.join(', ') })
    }
  }
  if (variant.backend === 'cpu' && req.backends.includes('cpu')) warn('cpuSlow')
  else if (req.experimentalBackends?.includes(variant.backend)) warn('experimentalBackend', { backend: variant.backend })

  // GPU memory: dedicated VRAM, or unified memory on Apple Silicon.
  if (variant.backend === 'cuda' || variant.backend === 'rocm') {
    const vram = req.multiGpu && variant.backend === 'cuda' ? totalNvidiaVram(profile) : gpu?.vramMb
    if (vram == null) warn('vramUnknown', { need: gb(req.minGpuMemoryMb) })
    else if (vram < req.minGpuMemoryMb * 0.6) block('vram', { have: gb(vram), need: gb(req.minGpuMemoryMb) })
    else if (vram < req.minGpuMemoryMb) warn('vramLow', { have: gb(vram), need: gb(req.minGpuMemoryMb) })
  } else if (variant.backend === 'mps' && profile.ramMb < req.minGpuMemoryMb + 8192) {
    warn('unifiedLow', { have: gb(profile.ramMb), need: gb(req.minGpuMemoryMb + 8192) })
  }

  if (profile.ramMb < req.minRamMb * 0.5) block('ram', { have: gb(profile.ramMb), need: gb(req.minRamMb) })
  else if (profile.ramMb < req.minRamMb) warn('ramLow', { have: gb(profile.ramMb), need: gb(req.minRamMb) })

  if (req.needsToolchain && variant.backend !== 'cpu') {
    const tc = profile.toolchain ?? { cxx: null, nvcc: null }
    if (req.needsToolchain.cxx) {
      if (tc.cxx === false) block('compiler', { os: profile.os.platform })
      else if (tc.cxx === null) warn('compilerUnknown')
    }
    if (req.needsToolchain.nvcc && variant.backend === 'cuda') {
      if (!tc.nvcc) block('cudaToolkit')
      else if (!tc.nvcc.startsWith('12.')) warn('cudaToolkitVersion', { version: tc.nvcc })
    }
  }

  if (profile.freeDiskMb != null && profile.freeDiskMb < req.diskMb) block('disk', { have: gb(profile.freeDiskMb), need: gb(req.diskMb) })

  const level: CompatLevel = issues.some((i) => i.severity === 'block') ? 'unsupported' : issues.length ? 'limited' : 'ok'
  return { level, variant: level === 'unsupported' ? null : variant, gpu, issues }
}
