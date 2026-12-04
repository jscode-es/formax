/** Local language model for the assistant (llama.cpp server + a small GGUF model). */

export type LlmState = 'missing' | 'downloading' | 'ready' | 'running' | 'error'

export interface LlmStatus {
  state: LlmState
  model: { id: string; name: string; license: string; sizeBytes: number }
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
export type LlmMessage =
  | { role: 'system' | 'user'; content: string }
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
