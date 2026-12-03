import { create } from 'zustand'
import type { ShadingMode } from '@/engine/scene/shading'

/**
 * wireframe → edges only
 * solid     → neutral grey, fixed studio light (shape reading)
 * normals   → surface normals as colours
 * texture   → real materials/textures, unlit
 * lit       → real materials with scene lights
 */
export type { ShadingMode }

export const SHADING_MODES: ShadingMode[] = ['wireframe', 'solid', 'normals', 'texture', 'lit']

interface ViewportState {
  shading: ShadingMode
  grid: boolean
  setShading: (mode: ShadingMode) => void
  toggleGrid: () => void
}

export const useViewportStore = create<ViewportState>((set) => ({
  shading: 'lit',
  grid: true,
  setShading: (shading) => set({ shading }),
  toggleGrid: () => set((s) => ({ grid: !s.grid })),
}))
