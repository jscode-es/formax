/** Local language model for the assistant (llama.cpp server + a GGUF model by tier, ADR 0044). */
import type { LlmChoice, LlmFit, LlmTier } from '../ai/llm-catalog'

export type LlmState = 'missing' | 'downloading' | 'ready' | 'running' | 'error'

export interface LlmStatus {
  state: LlmState
  model: { id: string; name: string; license: string; sizeBytes: number; tier: LlmTier; upstream: string; vision: boolean }
  /** What Settings › AI asks for ('auto' = the tier that fits this machine). */
  choice: LlmChoice
  /** Every tier with how it fits this machine and whether it is on disk. */
  options: { tier: LlmTier; name: string; sizeBytes: number; vision: boolean; fit: LlmFit; installed: boolean }[]
  /** llama.cpp build chosen for this machine. */
  backend: 'cpu' | 'vulkan' | 'metal'
  error?: string
}

export interface LlmProgress {
  phase: 'runtime' | 'model' | 'verify' | 'start'
  /** 0..1, or null when unknown. */
  progress: number | null
  received?: number
  total?: number
}

/** OpenAI-compatible chat messages (what llama-server's /v1/chat/completions accepts). */
export type LlmContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

export type LlmMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | LlmContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: LlmToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string }

export interface LlmToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface LlmTool {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export interface LlmChatRequest {
  messages: LlmMessage[]
  tools?: LlmTool[]
  maxTokens?: number
  temperature?: number
}

export interface LlmChatResponse {
  content: string | null
  toolCalls: LlmToolCall[]
  finishReason: string | null
}
