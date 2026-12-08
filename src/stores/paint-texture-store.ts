import { create } from 'zustand'
import type { FillImage } from '@/geometry/paint/paint-fill'

/** A texture of the user's to paint with (imported or generated with AI). */
export interface PaintTexture {
  id: string
  name: string
  image: FillImage
}

/** The user's paint textures (ADR 0036), saved in userData/paint-textures.json by lib/paint/fills. */
export const usePaintTextureStore = create<{ textures: PaintTexture[]; loaded: boolean }>(() => ({ textures: [], loaded: false }))
