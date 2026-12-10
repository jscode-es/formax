/**
 * Saved assistant conversation (userData/assistant-conversation.json).
 * Pure validation: an old, partial or hand-edited file never breaks boot — invalid
 * messages are dropped one by one and anything unreadable means "no conversation".
 */
import { z } from 'zod'
import type { LlmMessage } from '@shared/types/llm'
import type { AssistantEngine, AssistantMessage } from '@/stores/assistant-store'

export const CONVERSATION_VERSION = 1
export const MAX_SAVED_MESSAGES = 200
export const MAX_SAVED_HISTORY = 12

const params = z.record(z.string(), z.union([z.string(), z.number()])).optional()
const action = z.object({ command: z.string(), labelKey: z.string(), labelParams: params })
const id = z.number().int().nonnegative()

const message = z.discriminatedUnion('from', [
  z.object({ id, from: z.literal('user'), text: z.string() }),
  z.object({ id, from: z.literal('assistant'), textKey: z.string(), params, actions: z.array(action).catch([]) }),
  z.object({ id, from: z.literal('agent'), agent: z.string(), text: z.string() }),
  z.object({ id, from: z.literal('tool'), name: z.string() }),
  z.object({ id, from: z.literal('status'), textKey: z.string(), params, tone: z.enum(['ok', 'error']).optional() }),
])

const historyEntry = z.object({ role: z.enum(['user', 'assistant']), content: z.string() })
const engine = z.enum(['local', 'claude', 'copilot', 'codex'])

export interface SavedConversation {
  version: number
  engine: AssistantEngine
  messages: AssistantMessage[]
  llmHistory: LlmMessage[]
}

/** Status lines that only made sense while a turn was running are not restored. */
const TRANSIENT_STATUS = /\.(thinking|running|working|connecting|starting)$/

export function parseConversation(raw: unknown): SavedConversation | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (obj.version !== CONVERSATION_VERSION) return null
  const messages: AssistantMessage[] = []
  const seen = new Set<number>()
  for (const item of Array.isArray(obj.messages) ? obj.messages : []) {
    const parsed = message.safeParse(item)
    if (!parsed.success || seen.has(parsed.data.id)) continue
    if (parsed.data.from === 'status' && TRANSIENT_STATUS.test(parsed.data.textKey)) continue
    seen.add(parsed.data.id)
    messages.push(parsed.data as AssistantMessage)
  }
  const llmHistory: LlmMessage[] = []
  for (const item of Array.isArray(obj.llmHistory) ? obj.llmHistory : []) {
    const parsed = historyEntry.safeParse(item)
    if (parsed.success) llmHistory.push(parsed.data)
  }
  const eng = engine.safeParse(obj.engine)
  return {
    version: CONVERSATION_VERSION,
    engine: eng.success ? eng.data : 'local',
    messages: messages.slice(-MAX_SAVED_MESSAGES),
    llmHistory: llmHistory.slice(-MAX_SAVED_HISTORY),
  }
}

export function serializeConversation(c: Omit<SavedConversation, 'version'>): string {
  const llmHistory = c.llmHistory
    .filter((m): m is Extract<LlmMessage, { role: 'user' | 'assistant' }> => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : '' }))
    .filter((m) => m.content)
  return JSON.stringify({
    version: CONVERSATION_VERSION,
    engine: c.engine,
    messages: c.messages.slice(-MAX_SAVED_MESSAGES),
    llmHistory: llmHistory.slice(-MAX_SAVED_HISTORY),
  })
}
