import { create } from 'zustand'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import type { PrintReport } from '@/geometry/print/print-checks'
import { meshProblemMarkers, type MeshProblemMarkers, type MeshReport } from '@/geometry/repair/analyze'

/** Last analysis per mesh node; `mesh` tells whether the report still matches the document. */
interface MeshReportState {
  reports: Record<string, { mesh: MeshData; report: MeshReport; print?: PrintReport }>
  set: (nodeId: string, mesh: MeshData, report: MeshReport, print?: PrintReport) => void
  /** Print 3D › Checks › Show problems in the viewport (B10.5). */
  showProblems: boolean
  setShowProblems: (on: boolean) => void
  /** Markers of the last mesh asked for, computed once per mesh. */
  markers: { mesh: MeshData; markers: MeshProblemMarkers } | null
  markersFor: (mesh: MeshData) => MeshProblemMarkers
}

export const useMeshReportStore = create<MeshReportState>((set, get) => ({
  reports: {},
  set: (nodeId, mesh, report, print) => set((s) => ({ reports: { ...s.reports, [nodeId]: { mesh, report, ...(print ? { print } : {}) } } })),
  showProblems: true,
  setShowProblems: (on) => set({ showProblems: on }),
  markers: null,
  markersFor: (mesh) => {
    const cached = get().markers
    if (cached?.mesh === mesh) return cached.markers
    const markers = meshProblemMarkers(mesh)
    set({ markers: { mesh, markers } })
    return markers
  },
}))
