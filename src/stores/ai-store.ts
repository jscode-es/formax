import { create } from 'zustand'
import type { GenerationStage } from '@shared/ai/engine-protocol'
import type { ManagedModelEntry, ManagedModelId, ModelInstallProgress } from '@shared/types/ai-models'

/** local = on-device model, remote = external service, off = no provider configured. */
export type AiMode = 'local' | 'remote' | 'off'
export type ReferenceView = 'front' | 'back' | 'left' | 'right' | 'top'
export type AiInputTab = 'text' | 'single' | 'batch' | 'multiview'
/** AI tasks that use the GPU: only one runs at a time (see lib/ai/busy.ts). */
export type AiTask = 'generate' | 'texture' | 'image'
/** What the AI panel makes: 3D models, or reference images for them (image studio). */
export type AiStudio = 'model' | 'image'
/** Image studio framing: an object in 3/4, a front view, or a character turnaround sheet. */
export type ImageStyle = 'object' | 'front' | 'turnaround'

/** Live generation state shown over the viewport. Only what the provider really reports. */
export interface GenerationStatus {
  jobId: string
  provider: string
  /** 'cloud' / 'cloudTexture' = waiting for a cloud service to generate or texture (a percentage at most, no stages). */
  stage: GenerationStage | 'cloud' | 'cloudTexture' | null
  /** Real fraction of the current stage, or null when the model cannot report it. */
  progress: number | null
  /** `visual` = decorative particles; `geometry` = real data from the model. */
  representation: 'visual' | 'geometry'
  /** When the job really started (ms since epoch), to show the elapsed time. */
  startedAt: number
}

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
  models: ManagedModelEntry[]
  installProgress: Partial<Record<ManagedModelId, ModelInstallProgress>>
  setInstallProgress: (p: ModelInstallProgress | null, id?: ManagedModelId) => void

  /** The AI task in progress, from the click until its result is in the scene (or it fails). */
  busy: AiTask | null
  setBusy: (busy: AiTask | null) => void
  /** Text tab: one description per line, generated in a row (B6.7). */
  batchMode: boolean
  setBatchMode: (on: boolean) => void
  /** Variants per description in batch mode (1–8). */
  variants: number
  setVariants: (n: number) => void
  /** Piece of the running batch (1-based). */
  batch: { index: number; total: number } | null
  setBatch: (batch: { index: number; total: number } | null) => void

  generation: GenerationStatus | null
  setGeneration: (g: GenerationStatus | null) => void
  patchGeneration: (patch: Partial<GenerationStatus>) => void

  tab: AiInputTab
  prompt: string
  single: ReferenceImage | null
  /** "Batch" tab: one model per image. */
  images: ReferenceImage[]
  addImages: (imgs: ReferenceImage[]) => void
  removeImage: (index: number) => void
  clearImages: () => void
  views: Partial<Record<ReferenceView, ReferenceImage>>

  setTab: (tab: AiInputTab) => void
  setPrompt: (prompt: string) => void
  /** Image tabs (one view, batch, multiview): notes about what the pictures cannot show (core/ai/notes). */
  notes: string
  setNotes: (notes: string) => void
  setSingle: (img: ReferenceImage | null) => void
  setView: (view: ReferenceView, img: ReferenceImage | null) => void

  /** Image studio (AI › Image). */
  studio: AiStudio
  setStudio: (studio: AiStudio) => void
  imagePrompt: string
  setImagePrompt: (prompt: string) => void
  imageStyle: ImageStyle
  setImageStyle: (style: ImageStyle) => void
  /** Images per click (1–4). */
  imageCount: number
  setImageCount: (n: number) => void
  /** Generated images, newest first. */
  gallery: ReferenceImage[]
  addToGallery: (imgs: ReferenceImage[]) => void
  removeFromGallery: (index: number) => void
  clearGallery: () => void
}

/** Most images in one batch (each takes minutes to generate). */
export const MAX_BATCH_IMAGES = 30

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
  busy: null,
  setBusy: (busy) => set({ busy }),
  batchMode: false,
  setBatchMode: (batchMode) => set({ batchMode }),
  variants: 1,
  setVariants: (n) => set({ variants: Math.max(1, Math.min(8, Math.round(n) || 1)) }),
  batch: null,
  setBatch: (batch) => set({ batch }),
  generation: null,
  setGeneration: (generation) => set({ generation }),
  patchGeneration: (patch) => set((s) => (s.generation ? { generation: { ...s.generation, ...patch } } : {})),
  tab: 'multiview',
  prompt: '',
  single: null,
  images: [],
  addImages: (imgs) => set((s) => ({ images: [...s.images, ...imgs].slice(0, MAX_BATCH_IMAGES) })),
  removeImage: (index) =>
    set((s) => {
      revoke(s.images[index])
      return { images: s.images.filter((_, i) => i !== index) }
    }),
  clearImages: () =>
    set((s) => {
      s.images.forEach(revoke)
      return { images: [] }
    }),
  views: {},
  setTab: (tab) => set({ tab }),
  setPrompt: (prompt) => set({ prompt }),
  notes: '',
  setNotes: (notes) => set({ notes }),
  setSingle: (single) => {
    revoke(get().single)
    set({ single })
  },
  setView: (view, img) => {
    revoke(get().views[view])
    set((s) => ({ views: { ...s.views, [view]: img ?? undefined } }))
  },
  studio: 'model',
  setStudio: (studio) => set({ studio }),
  imagePrompt: '',
  setImagePrompt: (imagePrompt) => set({ imagePrompt }),
  imageStyle: 'object',
  setImageStyle: (imageStyle) => set({ imageStyle }),
  imageCount: 2,
  setImageCount: (n) => set({ imageCount: Math.max(1, Math.min(4, Math.round(n) || 1)) }),
  gallery: [],
  addToGallery: (imgs) => set((s) => ({ gallery: [...imgs, ...s.gallery].slice(0, MAX_GALLERY) })),
  removeFromGallery: (index) =>
    set((s) => {
      revoke(s.gallery[index])
      return { gallery: s.gallery.filter((_, i) => i !== index) }
    }),
  clearGallery: () =>
    set((s) => {
      s.gallery.forEach(revoke)
      return { gallery: [] }
    }),
}))

/** Images kept in the studio gallery (the oldest go first). */
export const MAX_GALLERY = 24
