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
  /** Model alias or full name (e.g. "opus", "claude-sonnet-5-5", "auto"); absent = the CLI's default. */
  model?: string
  /** Reasoning effort; absent = the CLI's default. */
  effort?: AgentEffort
}

export const AGENT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type AgentEffort = (typeof AGENT_EFFORTS)[number]

/** Model and effort used until the user picks others (Settings › AI or the assistant). */
export const AGENT_DEFAULTS = {
  claude: { model: 'sonnet', effort: 'medium' },
  copilot: { model: 'claude-sonnet-4.6', effort: 'medium' },
} as const

/** Models offered per agent (a model saved by hand that is not listed is kept and shown too). */
export const AGENT_MODEL_SUGGESTIONS: Record<AgentId, string[]> = {
  claude: ['opus', 'sonnet', 'haiku', 'fable', 'opusplan', 'opus[1m]', 'sonnet[1m]'],
  copilot: ['auto', 'claude-sonnet-4.6', 'claude-haiku-4.5', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.3-codex'],
  codex: [],
}

/** Streamed progress of an agent session. */
export type AgentEvent =
  | { sessionId: string; kind: 'text'; text: string }
  | { sessionId: string; kind: 'tool'; name: string }
  | { sessionId: string; kind: 'done'; ok: boolean; text?: string }
  | { sessionId: string; kind: 'error'; message: string }
