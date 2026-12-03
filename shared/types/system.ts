/** Hardware of the user's machine, detected by the main process (electron/main/system/hardware.ts). */
export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'other'

export interface GpuInfo {
  vendor: GpuVendor
  name: string
  /** Dedicated video memory (MB). Null when the system does not report it. */
  vramMb: number | null
  /** NVIDIA CUDA compute capability (e.g. 8.6, 12.0). */
  computeCapability: number | null
  driver: string | null
}

export interface HardwareProfile {
  os: { platform: string; release: string; arch: string }
  cpu: { model: string; cores: number }
  /** Total system memory (MB). On Apple Silicon this memory is shared with the GPU. */
  ramMb: number
  /** Free disk space where models are stored (MB), or null if unknown. */
  freeDiskMb: number | null
  gpus: GpuInfo[]
  /**
   * Native build tools (some models compile CUDA / C++ extensions on install).
   * null = could not be determined.
   */
  toolchain: {
    /** A C++ compiler is available (MSVC Build Tools on Windows, g++/clang++ elsewhere). */
    cxx: boolean | null
    /** CUDA Toolkit (nvcc) version, e.g. "12.8". */
    nvcc: string | null
  }
}
