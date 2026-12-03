import { create } from 'zustand'
import type { SculptBinding, SculptStats } from '@/engine/viewport/viewport-engine'

/**
 * Sculpt mode state for the UI. The mesh itself lives in the SculptSession (never here):
 * this store only holds the binding handed to the viewport and lightweight figures.
 */
interface SculptState {
  binding: SculptBinding | null
  /** Bumped when the session changed outside a stroke (undo/redo); `changed` = vertices or null for all. */
  revision: number
  changed: Uint32Array | null
  stats: SculptStats | null
  triangles: number
}

export const useSculptStore = create<SculptState>(() => ({
  binding: null,
  revision: 0,
  changed: null,
  stats: null,
  triangles: 0,
}))
