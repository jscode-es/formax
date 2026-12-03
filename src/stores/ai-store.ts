import { create } from 'zustand'

/** local = on-device model, remote = external service, off = no provider configured. */
export type AiMode = 'local' | 'remote' | 'off'
export type ReferenceView = 'front' | 'back' | 'left' | 'right' | 'top'
export type AiInputTab = 'text' | 'single' | 'multiview'

export interface ReferenceImage {
  name: string
  mime: string
  data: Uint8Array
  /** Object URL for previews (revoked when replaced). */
  previewUrl: string
}

interface AiState {
  mode: AiMode
  /** Active model or provider name, e.g. "TRELLIS". */
  model: string | null
  health: 'unknown' | 'checking' | 'ok' | 'error'
  healthMessage: string | null

  tab: AiInputTab
  prompt: string
  single: ReferenceImage | null
  views: Partial<Record<ReferenceView, ReferenceImage>>

  setTab: (tab: AiInputTab) => void
  setPrompt: (prompt: string) => void
  setSingle: (img: ReferenceImage | null) => void
  setView: (view: ReferenceView, img: ReferenceImage | null) => void
}

const revoke = (img?: ReferenceImage | null) => img && URL.revokeObjectURL(img.previewUrl)

export const useAiStore = create<AiState>((set, get) => ({
  mode: 'local',
  model: null,
  health: 'unknown',
  healthMessage: null,
  tab: 'multiview',
  prompt: '',
  single: null,
  views: {},
  setTab: (tab) => set({ tab }),
  setPrompt: (prompt) => set({ prompt }),
  setSingle: (single) => {
    revoke(get().single)
    set({ single })
  },
  setView: (view, img) => {
    revoke(get().views[view])
    set((s) => ({ views: { ...s.views, [view]: img ?? undefined } }))
  },
}))
