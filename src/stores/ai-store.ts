import { create } from 'zustand'
import type { ManagedModelId, ManagedModelInfo, ModelInstallProgress, ModelStatus } from '@shared/types/ai-models'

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

  /** Managed local models and their status (from the main process). */
  models: { info: ManagedModelInfo; status: ModelStatus }[]
  installProgress: Partial<Record<ManagedModelId, ModelInstallProgress>>
  setInstallProgress: (p: ModelInstallProgress | null, id?: ManagedModelId) => void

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
  models: [],
  installProgress: {},
  setInstallProgress: (p, id) =>
    set((s) => {
      const next = { ...s.installProgress }
      if (p) next[p.id] = p
      else if (id) delete next[id]
      return { installProgress: next }
    }),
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
