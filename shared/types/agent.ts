/** AI agent CLIs that can drive ForMax through its MCP server. */
export type AgentId = 'claude' | 'copilot' | 'codex'

export interface AgentInfo {
  id: AgentId
  name: string
  available: boolean
  version: string | null
  /** Supported by ForMax right now (Codex needs its app-server integration, see ADR 0006). */
  supported: boolean
}

/** main → renderer: list or run a scene tool. */
export interface AgentToolRequest {
  requestId: string
  kind: 'list' | 'call'
  name?: string
  args?: unknown
}

/** renderer → main. */
export interface AgentToolResponse {
  requestId: string
  tools?: { name: string; description: string; inputSchema: Record<string, unknown> }[]
  result?: unknown
  error?: string
}

export interface AgentRunRequest {
  sessionId: string
  agent: AgentId
  /** The user's instruction. */
  prompt: string
  /** Extra context (selection, workspace…) prepended to the instruction. */
  context?: string
}

/** Streamed progress of an agent session. */
export type AgentEvent =
  | { sessionId: string; kind: 'text'; text: string }
  | { sessionId: string; kind: 'tool'; name: string }
  | { sessionId: string; kind: 'done'; ok: boolean; text?: string }
  | { sessionId: string; kind: 'error'; message: string }
