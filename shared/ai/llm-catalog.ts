/**
 * Local language models for the assistant, by tier (ADR 0044). Every tier runs on llama.cpp from
 * a GGUF file; the app picks the tier that fits the machine ("auto") unless the user chooses one in
 * Settings › AI. Each model goes by a ForMax alias; the real model is shown in the license line.
 * Pure (no Node / Electron): tested with synthetic hardware profiles.
 */
import type { HardwareProfile } from '../types/system'

export type LlmTier = 'lite' | 'standard' | 'pro' | 'max'
export type LlmChoice = 'auto' | LlmTier

export const LLM_TIERS: readonly LlmTier[] = ['lite', 'standard', 'pro', 'max']
export const LLM_CHOICES: readonly LlmChoice[] = ['auto', ...LLM_TIERS]

export interface LlmFile {
  /** Path in the Hugging Face repository (on the CDN: "<repo>/<path>", ADR 0047). */
  path: string
  /** Size of the published file (bytes): shown before downloading; the CDN manifest has the exact size and SHA-256. */
  sizeBytes: number
}

export interface LlmModel {
  tier: LlmTier
  /** Folder under userData/ai/llm/models (never changes: installs depend on it). */
  id: string
  /** Its id in the ForMax CDN manifest (models/<cdnId>/…): the only place the app downloads it from (ADR 0047). */
  cdnId: string
  alias: string
  upstream: string
  license: { name: string; url: string }
  repo: string
  /** Weights; split GGUFs list every part, the first one is what llama-server loads. */
  weights: LlmFile[]
  /** Vision projector (mmproj): the model can look at viewport captures. */
  mmproj?: LlmFile
  /** Mixture of experts: on a GPU the experts stay in RAM (--cpu-moe), attention goes to VRAM. */
  moe?: boolean
  /** Context window the app asks llama-server for. */
  contextTokens: number
  /** Memory the model needs (RAM + usable VRAM, MB), and what makes it comfortable. */
  minMemoryMb: number
  /** Below this dedicated VRAM (MB) it runs on the CPU: works, but slowly. 0 = fine on CPU. */
  comfortableVramMb: number
}

const APACHE = (repo: string) => ({ name: 'Apache-2.0', url: `https://huggingface.co/${repo}` })

export const LLM_MODELS: Record<LlmTier, LlmModel> = {
  lite: {
    tier: 'lite',
    id: 'qwen3.5-2b-q4_k_m',
    cdnId: 'assistant-lite',
    alias: 'ForMax Assistant Lite',
    upstream: 'Qwen3.5-2B (Alibaba Qwen)',
    license: APACHE('Qwen/Qwen3.5-2B'),
    repo: 'unsloth/Qwen3.5-2B-GGUF',
    weights: [{ path: 'Qwen3.5-2B-Q4_K_M.gguf', sizeBytes: 1_280_835_840 }],
    contextTokens: 8192,
    minMemoryMb: 3_000,
    comfortableVramMb: 0,
  },
  standard: {
    tier: 'standard',
    id: 'qwen3.5-4b-q4_k_m',
    cdnId: 'assistant',
    alias: 'ForMax Assistant',
    upstream: 'Qwen3.5-4B (Alibaba Qwen)',
    license: APACHE('Qwen/Qwen3.5-4B'),
    repo: 'unsloth/Qwen3.5-4B-GGUF',
    weights: [{ path: 'Qwen3.5-4B-Q4_K_M.gguf', sizeBytes: 2_740_937_888 }],
    mmproj: { path: 'mmproj-F16.gguf', sizeBytes: 672_423_616 },
    contextTokens: 16384,
    minMemoryMb: 6_000,
    comfortableVramMb: 0,
  },
  pro: {
    tier: 'pro',
    id: 'qwen3.5-9b-q4_k_m',
    cdnId: 'assistant-pro',
    alias: 'ForMax Assistant Pro',
    upstream: 'Qwen3.5-9B (Alibaba Qwen)',
    license: APACHE('Qwen/Qwen3.5-9B'),
    repo: 'unsloth/Qwen3.5-9B-GGUF',
    weights: [{ path: 'Qwen3.5-9B-Q4_K_M.gguf', sizeBytes: 5_680_522_464 }],
    mmproj: { path: 'mmproj-F16.gguf', sizeBytes: 918_166_080 },
    contextTokens: 16384,
    minMemoryMb: 10_000,
    comfortableVramMb: 7_500,
  },
  max: {
    tier: 'max',
    id: 'qwen4-35b-a3b-q4_k_m',
    cdnId: 'assistant-max',
    alias: 'ForMax Assistant Max',
    upstream: 'Qwen4-35B-A3B (Alibaba Qwen)',
    license: APACHE('Qwen/Qwen4-35B-A3B'),
    repo: 'ggml-org/Qwen4-35B-A3B-GGUF',
    weights: [
      { path: 'Qwen4-35B-A3B-Q4_K_M-00001-of-00003.gguf', sizeBytes: 10_948_032 },
      { path: 'Qwen4-35B-A3B-Q4_K_M-00002-of-00003.gguf', sizeBytes: 27_989_660_224 },
      { path: 'Qwen4-35B-A3B-Q4_K_M-00003-of-00003.gguf', sizeBytes: 4_897_230_240 },
    ],
    mmproj: { path: 'mmproj-Qwen4-35B-A3B-Q8_0.gguf', sizeBytes: 614_194_208 },
    moe: true,
    contextTokens: 32768,
    minMemoryMb: 44_000,
    comfortableVramMb: 8_000,
  },
}

/** Every file of a model (weights first), with the folder-relative name it is stored under. */
export const llmFiles = (m: LlmModel): LlmFile[] => [...m.weights, ...(m.mmproj ? [m.mmproj] : [])]
export const llmSizeBytes = (m: LlmModel) => llmFiles(m).reduce((s, f) => s + f.sizeBytes, 0)

/** VRAM llama.cpp can use: the biggest discrete GPU (Vulkan), or ~70 % of unified memory on Apple. */
export function usableVramMb(hw: HardwareProfile): number {
  if (hw.os.platform === 'darwin' && hw.os.arch === 'arm64') return Math.round(hw.ramMb * 0.7)
  const vram = hw.gpus.filter((g) => g.vendor === 'nvidia' || g.vendor === 'amd' || g.vendor === 'intel').map((g) => g.vramMb ?? 0)
  return Math.max(0, ...vram)
}

export interface LlmFit {
  level: 'ok' | 'limited' | 'unsupported'
  /** i18n key under settings.llm.fit.* */
  reason?: 'memory' | 'slow' | 'disk'
}

/** How a model fits this machine. Apple unified memory counts once (it is the RAM). */
export function llmFit(m: LlmModel, hw: HardwareProfile): LlmFit {
  const apple = hw.os.platform === 'darwin' && hw.os.arch === 'arm64'
  const vram = usableVramMb(hw)
  const memory = apple ? hw.ramMb : hw.ramMb + vram
  if (memory < m.minMemoryMb) return { level: 'unsupported', reason: 'memory' }
  if (hw.freeDiskMb != null && hw.freeDiskMb * 1024 * 1024 < llmSizeBytes(m) * 1.05) return { level: 'unsupported', reason: 'disk' }
  if (m.comfortableVramMb > 0 && vram < m.comfortableVramMb) return { level: 'limited', reason: 'slow' }
  return { level: 'ok' }
}

/**
 * Tier for "auto": the best model that fits comfortably. Max is never picked on its own: it is a
 * ~34 GB download, so the user opts in from Settings › AI.
 */
export function autoLlmTier(hw: HardwareProfile | null): LlmTier {
  if (!hw) return 'standard'
  for (const tier of ['pro', 'standard'] as const) if (llmFit(LLM_MODELS[tier], hw).level === 'ok') return tier
  return 'lite'
}

export function resolveLlmTier(choice: LlmChoice | undefined, hw: HardwareProfile | null): LlmTier {
  return choice && choice !== 'auto' ? choice : autoLlmTier(hw)
}
