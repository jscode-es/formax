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

export const SHADING_MODES: ShadingMode[] = ['points', 'wireframe', 'solid', 'normals', 'uv', 'texture', 'lit']

interface ViewportState {
  shading: ShadingMode
  grid: boolean
  orthographic: boolean
  setOrthographic: (ortho: boolean) => void
  setShading: (mode: ShadingMode) => void
  toggleGrid: () => void
  /** See-through surfaces in the shaded modes (B16.6). */
  xray: boolean
  toggleXray: () => void
}

export const useViewportStore = create<ViewportState>((set) => ({
  shading: 'lit',
  grid: true,
  orthographic: false,
  setOrthographic: (orthographic) => set({ orthographic }),
  setShading: (shading) => set({ shading }),
  toggleGrid: () => set((s) => ({ grid: !s.grid })),
  xray: false,
  toggleXray: () => set((s) => ({ xray: !s.xray })),
}))
