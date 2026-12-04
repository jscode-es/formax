import { create } from 'zustand'
import type { CompareStats } from '@/geometry/analysis/compare'
import type { MeshData } from '@/geometry/mesh/mesh-data'

/** Last comparison (B10.4): the optimized node, the mesh data it was measured on and the result. */
export interface CompareEntry {
  nodeId: string
  referenceName: string
  mesh: MeshData
  distances: Float32Array
  stats: CompareStats
}

export const useCompareStore = create<{ entry: CompareEntry | null; showHeatmap: boolean }>(() => ({ entry: null, showHeatmap: true }))
