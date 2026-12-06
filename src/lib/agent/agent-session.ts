import i18n from '@/i18n'
import { errorText, log } from '@/lib/logging/logger'
import { useAssistantStore } from '@/stores/assistant-store'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { AGENT_DEFAULTS, type AgentEffort, type AgentId } from '@shared/types/agent'
import { useSettingsStore } from '@/stores/settings-store'
import { mcpToolList, toolByName } from './scene-tools'
import { flushPendingEdits } from '@/lib/document/pending-edits'

/**
 * Agent sessions: an agent CLI (Claude Code, Copilot CLI) edits the open scene through the
 * ForMax MCP tools. The renderer executes each tool call; the whole session is one undo step.
 */

/** Executes tool calls coming from the MCP server (installed once at app start). */
export function installAgentToolHost(): () => void {
  const api = window.formax
  if (!api) return () => {}
  return api.agent.onToolCall((req) => {
    if (req.kind === 'list') return api.agent.respondTool({ requestId: req.requestId, tools: mcpToolList() })
    const tool = req.name ? toolByName(req.name) : undefined
    if (!tool) return api.agent.respondTool({ requestId: req.requestId, error: `Unknown tool: ${req.name}` })
    const started = Date.now()
    log('info', 'agent', `Tool ${req.name}`, safeArgs(req.args))
    tool
      .run(req.args)
      .then((result) => {
        log('debug', 'agent', `Tool ${req.name} done (${Date.now() - started} ms)`)
        return api.agent.respondTool({ requestId: req.requestId, result })
      })
      .catch((err: unknown) => {
        log('warn', 'agent', `Tool ${req.name} failed: ${errorText(err)}`)
        return api.agent.respondTool({ requestId: req.requestId, error: (err as Error).message })
      })
  })
}

export async function refreshAgents(): Promise<void> {
  const api = window.formax
  if (!api) return
  useAssistantStore.getState().setAgents(await api.agent.list())
}

/** Selection and workspace, so the agent knows what "this" means. */
function contextLine(): string {
  const scene = getScene()
  const { selection } = useDocumentStore.getState()
  const selected = selection.ids.map((id) => scene.nodes[id]).filter(Boolean).map((n) => `"${n!.name}" (id ${n!.id})`)
  return [
    `ForMax context: workspace "${useWorkspaceStore.getState().active}"; ${Object.keys(scene.nodes).length} objects in the scene.`,
    selected.length ? `The user has selected: ${selected.join(', ')}. "This/it" refers to the selection.` : 'Nothing is selected.',
    `Reply in this language: ${i18n.language}.`,
  ].join(' ')
}

/** Model and effort the user picked for this agent (Settings or the assistant panel). */
export function agentChoice(agent: AgentId): { model?: string; effort?: AgentEffort } {
  const s = useSettingsStore.getState().values
  const defaults = agent === 'claude' || agent === 'copilot' ? AGENT_DEFAULTS[agent] : null
  const model = (agent === 'claude' ? s.claudeModel : agent === 'copilot' ? s.copilotModel : '').trim() || (defaults?.model ?? '')
  const effort = (agent === 'claude' ? s.claudeEffort : agent === 'copilot' ? s.copilotEffort : '') || (defaults?.effort ?? '')
  return { ...(VALID_MODEL.test(model) ? { model } : {}), ...(effort ? { effort } : {}) }
}

/** Same rule the main process enforces (it becomes a command-line argument). */
export const VALID_MODEL = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,79}$/

export async function runAgentSession(agent: AgentId, prompt: string): Promise<void> {
  const api = window.formax
  const store = useAssistantStore.getState()
  if (!api || store.running) return
  const info = store.agents.find((a) => a.id === agent)
  const name = info?.name ?? agent
  const sessionId = `ag_${Date.now().toString(36)}`
  flushPendingEdits()
  const doc = useDocumentStore.getState()
  const before = doc.history.past.length
  let changed = false

  store.setRunning(sessionId)
  const startedAt = Date.now()
  log('info', 'agent', `${name}: session started`, prompt.slice(0, 500))
  doc.setGroup({ key: sessionId, labelKey: 'history.agent', labelParams: { agent: name } })
  store.push({ from: 'status', textKey: 'assistant.agent.started', params: { agent: name } })

  const end = (ok: boolean, message?: string) => {
    off()
    log(message ? 'error' : 'info', 'agent', `${name}: session ${message ? `failed: ${message}` : ok ? 'finished' : 'ended'} (${((Date.now() - startedAt) / 1000).toFixed(1)} s)`)
    useDocumentStore.getState().setGroup(null)
    changed = useDocumentStore.getState().history.past.length > before
    const s = useAssistantStore.getState()
    s.setRunning(null)
    if (message) s.push({ from: 'status', textKey: 'assistant.agent.error', params: { message }, tone: 'error' })
    else s.push({ from: 'status', textKey: changed ? 'assistant.agent.doneChanged' : 'assistant.agent.doneNoChange', tone: ok ? 'ok' : 'error' })
    // Proposal: the user keeps or discards everything the agent did (it is one history step).
    if (changed) s.push({ from: 'proposal', sessionId, agent: name })
  }

  let lastText = ''
  const off = api.agent.onEvent((ev) => {
    if (ev.sessionId !== sessionId) return
    const s = useAssistantStore.getState()
    if (ev.kind === 'text') {
      lastText = ev.text
      s.push({ from: 'agent', agent: name, text: ev.text })
    } else if (ev.kind === 'tool') s.push({ from: 'tool', name: ev.name })
    else if (ev.kind === 'done') {
      if (ev.text && ev.text !== lastText) s.push({ from: 'agent', agent: name, text: ev.text })
      end(ev.ok)
    } else end(false, ev.message)
  })

  try {
    await api.agent.run({ sessionId, agent, prompt, context: contextLine(), ...agentChoice(agent) })
  } catch (err) {
    end(false, (err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  }
}

export function cancelAgentSession(): void {
  const { running } = useAssistantStore.getState()
  if (!running) return
  // Local model turns stop at the next step (the loop checks `running`).
  if (running.startsWith('llm_')) useAssistantStore.getState().setRunning(null)
  else window.formax?.agent.cancel(running)
}

/** Whether an agent session's changes are still the last step of the history (can be discarded). */
export function canDiscardAgentSession(sessionId: string): boolean {
  const past = useDocumentStore.getState().history.past
  return past[past.length - 1]?.mergeKey === `group:${sessionId}`
}

/** Undoes an agent session's changes (only while they are the last history step). */
export function discardAgentSession(messageId: number, sessionId: string): void {
  if (!canDiscardAgentSession(sessionId)) return
  useDocumentStore.getState().undo()
  useAssistantStore.getState().resolveProposal(messageId, 'discarded')
}

export function keepAgentSession(messageId: number): void {
  useAssistantStore.getState().resolveProposal(messageId, 'kept')
}

/** Tool arguments for the log, short (images and meshes are not worth logging). */
function safeArgs(args: unknown): string | undefined {
  try {
    const text = JSON.stringify(args, (_k, v: unknown) => (typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…` : v))
    return text && text !== '{}' ? text.slice(0, 1000) : undefined
  } catch {
    return undefined
  }
}
