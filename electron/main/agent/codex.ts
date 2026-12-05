/**
 * Codex CLI as an agent (B6.6, ADR 0024). Pure: the `codex exec` arguments and the reading of its
 * JSONL events, so both are tested without Codex installed. runner.ts spawns it.
 *
 * Safety, without --dangerously-bypass-approvals-and-sandbox:
 *  - sandbox read-only and approval "never" (nothing escalates; a command that needs more is refused);
 *  - only the ForMax MCP server is configured for this run, its tools pre-approved with the
 *    documented per-server `default_tools_approval_mode = "approve"`;
 *  - the session token reaches the bridge through `env_vars` (forwarded from Codex's environment),
 *    never on the command line; the working folder is an empty temporary one.
 */
import type { AgentEffort, AgentEvent } from '../../../shared/types/agent'

/** TOML value for a `-c key=value` override (TOML basic strings accept JSON's escapes). */
const toml = (v: string | number | string[] | Record<string, string>): string =>
  typeof v === 'number'
    ? String(v)
    : typeof v === 'string'
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? `[${v.map((s) => JSON.stringify(s)).join(', ')}]`
      : `{ ${Object.entries(v).map(([k, s]) => `${k} = ${JSON.stringify(s)}`).join(', ')} }`

/** Codex reasoning effort names (it has no "max"). */
const EFFORT: Record<AgentEffort, string> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'xhigh' }

export interface CodexRun {
  /** Empty working folder. */
  dir: string
  /** The ForMax MCP bridge: Electron running a script with ELECTRON_RUN_AS_NODE. */
  bridge: { command: string; args: string[] }
  prompt: string
  model?: string
  effort?: AgentEffort
}

/** Name of the variable that carries the MCP session token (set in Codex's environment). */
export const CODEX_TOKEN_VAR = 'FORMAX_MCP_TOKEN'

export function codexArgs(run: CodexRun): string[] {
  const c = (key: string, value: Parameters<typeof toml>[0]) => ['-c', `${key}=${toml(value)}`]
  return [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--sandbox', 'read-only',
    '--cd', run.dir,
    ...c('approval_policy', 'never'),
    ...c('mcp_servers.formax.command', run.bridge.command),
    ...c('mcp_servers.formax.args', run.bridge.args),
    ...c('mcp_servers.formax.env', { ELECTRON_RUN_AS_NODE: '1' }),
    ...c('mcp_servers.formax.env_vars', [CODEX_TOKEN_VAR]),
    ...c('mcp_servers.formax.default_tools_approval_mode', 'approve'),
    // AI generation tools run for minutes (the default MCP tool timeout is 60 s).
    ...c('mcp_servers.formax.tool_timeout_sec', 1800),
    ...(run.model ? ['--model', run.model] : []),
    ...(run.effort ? c('model_reasoning_effort', EFFORT[run.effort]) : []),
    // End of options: the prompt can start with "-" without being read as a flag.
    '--',
    run.prompt,
  ]
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})

/**
 * One `codex exec --json` line → the events ForMax shows, or the end of the turn.
 * Events: thread.started, turn.started, item.started|updated|completed, turn.completed,
 * turn.failed, error. Items: agent_message (text), mcp_tool_call (server, tool), reasoning…
 */
export function codexLine(sessionId: string, line: string): { events: AgentEvent[]; end?: { ok: boolean; message?: string } } {
  let msg: Json
  try {
    msg = obj(JSON.parse(line))
  } catch {
    return { events: [] }
  }
  const item = obj(msg.item)
  switch (msg.type) {
    case 'item.started':
      return item.type === 'mcp_tool_call' && typeof item.tool === 'string' ? { events: [{ sessionId, kind: 'tool', name: item.tool }] } : { events: [] }
    case 'item.completed':
      return item.type === 'agent_message' && typeof item.text === 'string' && item.text.trim() ? { events: [{ sessionId, kind: 'text', text: item.text }] } : { events: [] }
    case 'turn.completed':
      return { events: [], end: { ok: true } }
    case 'turn.failed':
      return { events: [], end: { ok: false, message: String(obj(msg.error).message ?? 'Codex turn failed').slice(0, 500) } }
    case 'error':
      return { events: [], end: { ok: false, message: String(msg.message ?? 'Codex error').slice(0, 500) } }
    default:
      return { events: [] }
  }
}
