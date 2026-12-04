import { create } from 'zustand'
import type { Canvas2DBinding } from '@/engine/canvas2d/canvas2d-view'
import type { Blend2D, Rect } from '@/geometry/raster/canvas-session'

export interface Layer2DInfo {
  id: string
  name: string
  opacity: number
  visible: boolean
  blend: Blend2D
}

/** Design 2D state for the UI (the pixels live in the CanvasSession, never here). */
interface Canvas2DState {
  /** Canvas being edited (document id). */
  activeId: string | null
  binding: Canvas2DBinding | null
  loading: boolean
  revision: number
  changed: Rect | null
  layers: Layer2DInfo[]
  activeLayer: string | null
}

export const useCanvas2DStore = create<Canvas2DState>(() => ({
  activeId: null,
  binding: null,
  loading: false,
  revision: 0,
  changed: null,
  layers: [],
  activeLayer: null,
}))
