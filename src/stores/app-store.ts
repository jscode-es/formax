import { create } from 'zustand'

export type AppPhase = 'booting' | 'ready' | 'error'

interface AppState {
  phase: AppPhase
  progress: number
  currentStepKey: string | null
  error: string | null
  setStep: (key: string, progress: number) => void
  setReady: () => void
  setError: (message: string) => void
}

export const useAppStore = create<AppState>((set) => ({
  phase: 'booting',
  progress: 0,
  currentStepKey: null,
  error: null,
  setStep: (currentStepKey, progress) => set({ currentStepKey, progress }),
  setReady: () => set({ phase: 'ready', progress: 1, currentStepKey: null }),
  setError: (error) => set({ phase: 'error', error }),
}))
