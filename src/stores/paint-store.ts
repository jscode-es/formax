import { create } from 'zustand'
import type { PaintBinding } from '@/engine/viewport/paint-controller'
import type { LayerInfo, PaintFocus } from '@/geometry/paint/layer-stack'
import type { DirtyRect } from '@/geometry/paint/paint-session'

/**
 * Texture painting state for the UI. The texels live in the PaintSession (never here):
 * this store holds the binding handed to the viewport and a revision for undo/redo uploads.
 */
interface PaintState {
  binding: PaintBinding | null
  /** True while the current texture is being decoded. */
  loading: boolean
  revision: number
  /** Changed texels of the last undo/redo (null = all). */
  changed: DirtyRect | null
  /** Layers of the painted channel, bottom to top (the base is implicit). */
  layers: LayerInfo[]
  focus: PaintFocus
}

export const usePaintStore = create<PaintState>(() => ({
  binding: null,
  loading: false,
  revision: 0,
  changed: null,
  layers: [],
  focus: { layer: 'base', target: 'content' },
}))
