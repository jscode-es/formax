import { describe, expect, it } from 'vitest'
import { evaluateModel, pickTorchVariant, totalNvidiaVram, type ModelRequirements } from '@shared/ai/compatibility'
import type { GpuInfo, HardwareProfile } from '@shared/types/system'

const gpu = (g: Partial<GpuInfo> & Pick<GpuInfo, 'vendor'>): GpuInfo => ({ name: g.vendor, vramMb: null, computeCapability: null, driver: null, ...g })
const pc = (p: Partial<HardwareProfile>): HardwareProfile => ({
  os: { platform: 'win32', release: '10', arch: 'x64' },
  cpu: { model: 'cpu', cores: 8 },
  ramMb: 32768,
  freeDiskMb: 500_000,
  gpus: [],
  toolchain: { cxx: true, nvcc: '12.8' },
  ...p,
})

const hunyuan: ModelRequirements = {
  backends: ['cuda', 'mps', 'cpu'],
  experimentalBackends: ['mps'],
  platforms: ['win32', 'linux', 'darwin'],
  minGpuMemoryMb: 6144,
  minRamMb: 16384,
  diskMb: 15360,
}
const trellis: ModelRequirements = {
  backends: ['cuda'],
  platforms: ['win32', 'linux'],
  experimentalPlatforms: ['win32'],
  minGpuMemoryMb: 16384,
  minRamMb: 16384,
  diskMb: 20480,
}

const rtx5070 = gpu({ vendor: 'nvidia', name: 'RTX 5070', vramMb: 12227, computeCapability: 12.0 })
const gtx1060 = gpu({ vendor: 'nvidia', name: 'GTX 1060', vramMb: 6144, computeCapability: 6.1 })

describe('pickTorchVariant', () => {
  it('chooses the CUDA line from the compute capability', () => {
    expect(pickTorchVariant(pc({ gpus: [rtx5070] })).variant.id).toBe('cu128')
    expect(pickTorchVariant(pc({ gpus: [gtx1060] })).variant.id).toBe('cu126')
  })
  it('prefers the NVIDIA card over an integrated GPU', () => {
    expect(pickTorchVariant(pc({ gpus: [gpu({ vendor: 'intel' }), rtx5070] })).gpu?.name).toBe('RTX 5070')
  })
  it('uses MPS on Apple Silicon and CPU on Intel Macs', () => {
    expect(pickTorchVariant(pc({ os: { platform: 'darwin', release: '24', arch: 'arm64' } })).variant).toMatchObject({ backend: 'mps', index: null })
    expect(pickTorchVariant(pc({ os: { platform: 'darwin', release: '20', arch: 'x64' } })).variant.backend).toBe('cpu')
  })
  it('uses ROCm for AMD on Linux, CPU (with a note) on Windows', () => {
    const amd = gpu({ vendor: 'amd', name: 'RX 7900' })
    expect(pickTorchVariant(pc({ os: { platform: 'linux', release: '6', arch: 'x64' }, gpus: [amd] })).variant.backend).toBe('rocm')
    const win = pickTorchVariant(pc({ gpus: [amd] }))
    expect(win.variant.backend).toBe('cpu')
    expect(win.issues.map((i) => i.key)).toContain('amdWindows')
  })
})

describe('evaluateModel', () => {
  it('is fully compatible on a capable NVIDIA machine', () => {
    expect(evaluateModel(pc({ gpus: [rtx5070] }), hunyuan)).toMatchObject({ level: 'ok', variant: { id: 'cu128' } })
  })
  it('warns about low VRAM and blocks when far too low', () => {
    expect(evaluateModel(pc({ gpus: [rtx5070] }), trellis).issues.map((i) => i.key)).toContain('vramLow')
    expect(evaluateModel(pc({ gpus: [gtx1060] }), trellis).level).toBe('unsupported')
  })
  it('runs Hunyuan on CPU only as a limited, slow option', () => {
    const r = evaluateModel(pc({ gpus: [] }), hunyuan)
    expect(r.level).toBe('limited')
    expect(r.variant?.backend).toBe('cpu')
    expect(r.issues.map((i) => i.key)).toContain('cpuSlow')
  })
  it('blocks TRELLIS without NVIDIA or on macOS', () => {
    expect(evaluateModel(pc({ gpus: [] }), trellis).level).toBe('unsupported')
    expect(evaluateModel(pc({ os: { platform: 'darwin', release: '24', arch: 'arm64' } }), trellis).issues.map((i) => i.key)).toContain('platform')
  })
  it('marks Hunyuan on Apple Silicon as experimental', () => {
    const r = evaluateModel(pc({ os: { platform: 'darwin', release: '24', arch: 'arm64' }, ramMb: 12288 }), hunyuan)
    expect(r.level).toBe('limited')
    expect(r.issues.map((i) => i.key)).toEqual(expect.arrayContaining(['experimentalBackend', 'unifiedLow']))
  })
  it('falls back to CPU when the GPU backend is not supported by the model', () => {
    const amdLinux = pc({ os: { platform: 'linux', release: '6', arch: 'x64' }, gpus: [gpu({ vendor: 'amd', name: 'RX', vramMb: 16000 })] })
    const r = evaluateModel(amdLinux, hunyuan)
    expect(r.variant?.backend).toBe('cpu')
    expect(r.issues.map((i) => i.key)).toContain('backendFallback')
  })
  it('checks the native toolchain for models that compile extensions', () => {
    const paint: ModelRequirements = { ...trellis, minGpuMemoryMb: 8192, needsToolchain: { cxx: true, nvcc: true } }
    expect(evaluateModel(pc({ gpus: [rtx5070] }), paint).level).not.toBe('unsupported')
    expect(evaluateModel(pc({ gpus: [rtx5070], toolchain: { cxx: false, nvcc: '12.8' } }), paint).issues.map((i) => i.key)).toContain('compiler')
    expect(evaluateModel(pc({ gpus: [rtx5070], toolchain: { cxx: true, nvcc: null } }), paint).issues.map((i) => i.key)).toContain('cudaToolkit')
    expect(evaluateModel(pc({ gpus: [rtx5070], toolchain: { cxx: null, nvcc: '11.8' } }), paint).issues.map((i) => i.key)).toEqual(
      expect.arrayContaining(['compilerUnknown', 'cudaToolkitVersion']),
    )
  })
  it('blocks when there is not enough disk or RAM', () => {
    expect(evaluateModel(pc({ gpus: [rtx5070], freeDiskMb: 4000 }), hunyuan).issues.map((i) => i.key)).toContain('disk')
    expect(evaluateModel(pc({ gpus: [rtx5070], ramMb: 4096 }), hunyuan).level).toBe('unsupported')
  })

  it('adds up the VRAM of every NVIDIA card for models that spread over them', () => {
    const imageMax: ModelRequirements = { backends: ['cuda'], platforms: ['win32', 'linux'], minGpuMemoryMb: 230 * 1024, minRamMb: 16384, diskMb: 20480, multiGpu: true }
    const h100 = gpu({ vendor: 'nvidia', name: 'H100', vramMb: 81559, computeCapability: 9.0 })
    expect(evaluateModel(pc({ gpus: [rtx5070] }), imageMax).issues.map((i) => i.key)).toContain('vram')
    expect(evaluateModel(pc({ gpus: [rtx5070] }), imageMax).level).toBe('unsupported')
    expect(evaluateModel(pc({ gpus: [h100, h100, h100] }), imageMax).level).toBe('ok')
    // One card alone is judged by itself when the model does not spread.
    expect(evaluateModel(pc({ gpus: [h100, h100, h100] }), { ...imageMax, multiGpu: false }).issues.map((i) => i.key)).toContain('vram')
  })
  it('totals NVIDIA VRAM only when every card reports it', () => {
    expect(totalNvidiaVram(pc({ gpus: [rtx5070, rtx5070, gpu({ vendor: 'intel', vramMb: 128 })] }))).toBe(12227 * 2)
    expect(totalNvidiaVram(pc({ gpus: [rtx5070, gpu({ vendor: 'nvidia' })] }))).toBeNull()
    expect(totalNvidiaVram(pc({ gpus: [] }))).toBeNull()
  })
})
