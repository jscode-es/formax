import { create } from 'zustand'
import type { WeightBinding } from '@/engine/viewport/weight-paint-controller'

/**
 * Weight painting state for the UI. The weights live in the WeightSession (never here): this
 * store holds the binding handed to the viewport and a revision for repaints (undo/redo, bone).
 */
interface WeightPaintState {
  binding: WeightBinding | null
  revision: number
  /** Vertices changed by the last undo/redo (null = all, e.g. another bone). */
  changed: number[] | null
  /** Name of the bone being painted, for the panel. */
  boneName: string | null
}

export const useWeightPaintStore = create<WeightPaintState>(() => ({ binding: null, revision: 0, changed: null, boneName: null }))
