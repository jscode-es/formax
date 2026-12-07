/** Minimal typed event emitter for core ↔ engine ↔ UI notifications. */
export class Emitter<Events extends Record<string, unknown>> {
  private listeners = new Map<keyof Events, Set<(payload: never) => void>>()

  on<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): () => void {
    let set = this.listeners.get(event)
    if (!set) this.listeners.set(event, (set = new Set()))
    set.add(listener as (payload: never) => void)
    return () => set.delete(listener as (payload: never) => void)
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    for (const l of this.listeners.get(event) ?? []) (l as (p: Events[K]) => void)(payload)
  }
}

export interface CoreEvents extends Record<string, unknown> {
  /** Request the viewport to frame these nodes (empty = whole scene). */
  'viewport:frame': { nodeIds: readonly string[] }
  /** Align the viewport camera to a preset view. */
  'viewport:view': { preset: 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom' }
  /** Toggle (or set) orthographic projection. */
  'viewport:projection': { orthographic?: boolean }
  /** Renders the viewport and hands back a PNG data URL (null if there is no viewport). */
  'viewport:capture': { resolve: (dataUrl: string | null) => void }
  /** Off-screen contact sheets of some nodes from several views, one PNG per mode (B6.9). */
  'viewport:review-views': {
    nodeIds: readonly string[]
    views: readonly import('../ai/art-director').ReviewView[]
    size: number
    modes: readonly ('clay' | 'textured')[]
    resolve: (sheets: Blob[] | null) => void
  }
  /** Current view of the viewport camera (to place a new camera node), null without a viewport. */
  /** Edit mode knife (K): the viewport starts drawing a cut line. */
  'viewport:knife': Record<string, never>
  'viewport:camera': { resolve: (view: { position: [number, number, number]; rotation: [number, number, number]; target: [number, number, number]; fov: number } | null) => void }
  /** Final render (B13.2): the viewport renders the scene with these settings. */
  /** `accept` is called synchronously by the viewport that takes the job (none = no viewport). */
  'render:still': { request: import('../render/render-types').RenderRequest; onProgress?: (fraction: number) => void; signal?: AbortSignal; accept: () => void; resolve: (result: Blob | null) => void }
  /** Progressive AI generation preview (B6.5). Positions are model-space xyz triplets. */
  'ai:preview':
    | { phase: 'start'; visual: boolean }
    | { phase: 'progress'; progress: number | null }
    | { phase: 'points'; positions: Float32Array; colors?: Float32Array }
    | { phase: 'finish'; nodeIds: readonly string[] }
    | { phase: 'end' }
  /** A command finished; useful for status messages. */
  'history:changed': { labelKey: string | null }
}

export const coreEvents = new Emitter<CoreEvents>()
