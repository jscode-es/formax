import { create } from 'zustand'
import type { AssistantReply } from '@/ai/assistant/types'

export type NewAssistantMessage = { from: 'user'; text: string } | ({ from: 'assistant' } & AssistantReply)
export type AssistantMessage = NewAssistantMessage & { id: number }

interface AssistantState {
  messages: AssistantMessage[]
  push: (message: NewAssistantMessage) => void
  clear: () => void
}

let seq = 0

/** Conversation with the assistant (session only). */
export const useAssistantStore = create<AssistantState>((set) => ({
  messages: [],
  push: (message) => set((s) => ({ messages: [...s.messages.slice(-99), { ...message, id: ++seq }] })),
  clear: () => set({ messages: [] }),
}))
