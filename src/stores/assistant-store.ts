import { create } from 'zustand'
import type { AssistantReply } from '@/ai/assistant/types'
import type { AgentId, AgentInfo } from '@shared/types/agent'
import type { LlmMessage, LlmStatus } from '@shared/types/llm'

/** Who answers in the assistant panel: the built-in local assistant or an agent CLI. */
export type AssistantEngine = 'local' | AgentId

export type NewAssistantMessage =
  | { from: 'user'; text: string }
  | ({ from: 'assistant' } & AssistantReply)
  /** Free text written by an agent CLI. */
  | { from: 'agent'; agent: string; text: string }
  /** A ForMax tool the agent called. */
  | { from: 'tool'; name: string }
  /** Status line (i18n key). */
  | { from: 'status'; textKey: string; params?: Record<string, string | number>; tone?: 'ok' | 'error' }
  /** An agent session changed the scene: keep or discard its changes (one undo step). */
  | { from: 'proposal'; sessionId: string; agent: string; resolved?: 'kept' | 'discarded' }
export type AssistantMessage = NewAssistantMessage & { id: number }

interface AssistantState {
  messages: AssistantMessage[]
  engine: AssistantEngine
  agents: AgentInfo[]
  /** Running agent session id. */
  running: string | null
  /** Local language model for the built-in assistant (null = not checked / browser). */
  llm: LlmStatus | null
  setLlm: (llm: LlmStatus | null) => void
  /** Conversation memory of the local model (user/assistant text only; persisted). */
  llmHistory: LlmMessage[]
  setLlmHistory: (history: LlmMessage[]) => void
  /** Restores a saved conversation (boot). */
  restore: (saved: { messages: AssistantMessage[]; engine: AssistantEngine; llmHistory: LlmMessage[] }) => void
  push: (message: NewAssistantMessage) => void
  clear: () => void
  setEngine: (engine: AssistantEngine) => void
  setAgents: (agents: AgentInfo[]) => void
  setRunning: (id: string | null) => void
  /** Marks an agent proposal as kept or discarded. */
  resolveProposal: (id: number, how: 'kept' | 'discarded') => void
}

let seq = 0

/** Conversation with the assistant (persisted by lib/assistant/conversation-persistence). */
export const useAssistantStore = create<AssistantState>((set) => ({
  messages: [],
  engine: 'local',
  agents: [],
  running: null,
  llm: null,
  setLlm: (llm) => set({ llm }),
  llmHistory: [],
  setLlmHistory: (llmHistory) => set({ llmHistory: llmHistory.slice(-12) }),
  restore: ({ messages, engine, llmHistory }) => {
    seq = messages.reduce((max, m) => Math.max(max, m.id), seq)
    set({ messages: messages.slice(-200), engine, llmHistory: llmHistory.slice(-12) })
  },
  push: (message) => set((s) => ({ messages: [...s.messages.slice(-199), { ...message, id: ++seq }] })),
  clear: () => set({ messages: [], llmHistory: [] }),
  setEngine: (engine) => set({ engine }),
  setAgents: (agents) => set({ agents }),
  resolveProposal: (id, how) => set((s) => ({ messages: s.messages.map((m) => (m.id === id && m.from === 'proposal' ? { ...m, resolved: how } : m)) })),
  setRunning: (running) => set({ running }),
}))
