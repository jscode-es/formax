import { create } from 'zustand'

/** local = on-device model, remote = external service, off = no provider configured. */
export type AiMode = 'local' | 'remote' | 'off'

interface AiState {
  mode: AiMode
  /** Active model or provider name, e.g. "TripoSR" or "Ollama". */
  model: string | null
}

export const useAiStore = create<AiState>(() => ({ mode: 'off', model: null }))
