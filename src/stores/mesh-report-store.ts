import { create } from 'zustand'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import type { PrintReport } from '@/geometry/print/print-checks'
import type { MeshReport } from '@/geometry/repair/analyze'

/** Last analysis per mesh node; `mesh` tells whether the report still matches the document. */
interface MeshReportState {
  reports: Record<string, { mesh: MeshData; report: MeshReport; print?: PrintReport }>
  set: (nodeId: string, mesh: MeshData, report: MeshReport, print?: PrintReport) => void
}

export const useMeshReportStore = create<MeshReportState>((set) => ({
  reports: {},
  set: (nodeId, mesh, report, print) => set((s) => ({ reports: { ...s.reports, [nodeId]: { mesh, report, ...(print ? { print } : {}) } } })),
}))
