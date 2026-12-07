import { create } from 'zustand'
import type { BrushPreset } from '@/geometry/paint/brush-presets'

/** A brush the user made from an image: its preset and its tip (8-bit grey, `size` square). */
export interface CustomBrush extends BrushPreset {
  custom: true
  name: string
  tipSize: number
  tipBytes: Uint8Array
}

/** Custom paint brushes (B8.4), saved in userData/brushes.json by lib/paint/brushes. */
export const useBrushStore = create<{ custom: CustomBrush[]; loaded: boolean }>(() => ({ custom: [], loaded: false }))
