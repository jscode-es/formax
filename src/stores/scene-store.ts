import { create } from 'zustand'

export interface SceneStats {
  objects: number
  vertices: number
  faces: number
  selected: number
}

interface SceneState {
  stats: SceneStats
  setStats: (stats: Partial<SceneStats>) => void
}

export const useSceneStore = create<SceneState>((set) => ({
  stats: { objects: 0, vertices: 0, faces: 0, selected: 0 },
  setStats: (stats) => set((s) => ({ stats: { ...s.stats, ...stats } })),
}))
