import { describe, expect, it } from 'vitest'
import { LLM_MODELS, autoLlmTier, llmFit, llmSizeBytes, resolveLlmTier, usableVramMb } from '../../../shared/ai/llm-catalog'
import type { HardwareProfile } from '../../../shared/types/system'

const hw = (o: { platform?: string; arch?: string; ramGb: number; vramGb?: number; vendor?: 'nvidia' | 'amd' | 'intel'; diskGb?: number | null }): HardwareProfile => ({
  os: { platform: o.platform ?? 'win32', release: '10', arch: o.arch ?? 'x64' },
  cpu: { model: 'cpu', cores: 8 },
  ramMb: o.ramGb * 1024,
  freeDiskMb: o.diskGb === null ? null : (o.diskGb ?? 500) * 1024,
  gpus: o.vramGb ? [{ vendor: o.vendor ?? 'nvidia', name: 'gpu', vramMb: o.vramGb * 1024, computeCapability: null, driver: null }] : [],
  toolchain: { cxx: null, nvcc: null },
})

describe('llm catalog', () => {
  it('picks Pro on a 12 GB NVIDIA card (the RTX 5070 of the project owner)', () => {
    expect(autoLlmTier(hw({ ramGb: 32, vramGb: 12 }))).toBe('pro')
  })
  it('picks Standard on a laptop without a GPU and Lite on a small one', () => {
    expect(autoLlmTier(hw({ ramGb: 16 }))).toBe('standard')
    expect(autoLlmTier(hw({ ramGb: 4 }))).toBe('lite')
  })
  it('never picks Max on its own, even on a big machine', () => {
    expect(autoLlmTier(hw({ ramGb: 128, vramGb: 48 }))).toBe('pro')
    expect(resolveLlmTier('max', hw({ ramGb: 128, vramGb: 48 }))).toBe('max')
  })
  it('defaults to Standard when the hardware is unknown', () => {
    expect(resolveLlmTier('auto', null)).toBe('standard')
  })
  it('counts Apple unified memory once', () => {
    const mac = hw({ platform: 'darwin', arch: 'arm64', ramGb: 32 })
    expect(usableVramMb(mac)).toBe(Math.round(32 * 1024 * 0.7))
    expect(llmFit(LLM_MODELS.max, mac).level).toBe('unsupported')
    expect(llmFit(LLM_MODELS.pro, mac).level).toBe('ok')
  })
  it('Max needs RAM + VRAM for its ~34 GB and is slow without a GPU', () => {
    expect(llmFit(LLM_MODELS.max, hw({ ramGb: 32, vramGb: 12 }))).toEqual({ level: 'ok' })
    expect(llmFit(LLM_MODELS.max, hw({ ramGb: 16, vramGb: 12 }))).toEqual({ level: 'unsupported', reason: 'memory' })
    expect(llmFit(LLM_MODELS.max, hw({ ramGb: 64 }))).toEqual({ level: 'limited', reason: 'slow' })
  })
  it('refuses a model that does not fit on the disk', () => {
    expect(llmFit(LLM_MODELS.max, hw({ ramGb: 64, vramGb: 16, diskGb: 20 }))).toEqual({ level: 'unsupported', reason: 'disk' })
    expect(llmFit(LLM_MODELS.lite, hw({ ramGb: 8, diskGb: null })).level).toBe('ok')
  })
  it('lists split weights first and adds the vision projector', () => {
    expect(LLM_MODELS.max.weights[0]!.path).toMatch(/00001-of-00003/)
    expect(llmSizeBytes(LLM_MODELS.max)).toBeGreaterThan(33e9)
    expect(LLM_MODELS.lite.mmproj).toBeUndefined()
  })
})
