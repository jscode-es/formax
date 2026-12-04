/**
 * Print 3D workspace actions (B14.1): checks on the part as it sits in the scene (world space),
 * scale-to-size and "make solid". Units: the scene is in metres, the printer options in mm.
 */
import { toast } from '@/lib/notify/toast'
import { meshTargets } from '@/core/project/scene-ops'
import { setTransform } from '@/core/commands/scene-commands'
import { worldMatrix } from '@/core/project/world'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { mirrors, transformPositions } from '@/geometry/mesh/transform'
import type { PrintReport } from '@/geometry/print/print-checks'
import type { MeshReport } from '@/geometry/repair/analyze'
import i18n from '@/i18n'
import { repairSelection } from '@/lib/jobs/mesh-jobs'
import { runJob } from '@/lib/jobs/queue'
import { runInWorker } from '@/lib/jobs/worker-pool'
import { useDocumentStore } from '@/stores/document-store'
import { useMeshReportStore } from '@/stores/mesh-report-store'
import { useOptionsStore } from '@/stores/options-store'

const MM = 0.001
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`print-3d.${key}`] as T | undefined) ?? fallback

function selectedMeshNodes(ids?: readonly string[]) {
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  return meshTargets(scene, ids ?? selection.ids)
    .map((id) => scene.nodes[id])
    .filter((n) => n?.kind === 'mesh')
    .map((n) => ({ node: n!, mesh: scene.meshes[(n as { meshId: string }).meshId]! }))
    .filter((x) => x.mesh)
}

/** The mesh with its world transform applied (winding kept outward for mirrored transforms). */
function worldMesh(nodeId: string, mesh: MeshData): MeshData {
  const m = worldMatrix(useDocumentStore.getState().history.present.scene, nodeId)
  let indices = mesh.indices
  if (mirrors(m)) {
    indices = mesh.indices.slice()
    for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2]!, indices[t + 1]!]
  }
  return { positions: transformPositions(mesh.positions, m), indices }
}

export interface PrintCheckResult {
  id: string
  name: string
  quality: MeshReport
  print: PrintReport
}

/** Print 3D › Run checks: quality + overhangs + wall thickness for the selected meshes. */
export async function runPrintChecks(ids?: readonly string[]): Promise<PrintCheckResult[]> {
  const targets = selectedMeshNodes(ids)
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return []
  }
  const options = { minThickness: opt('minThickness', 0.8) * MM, overhangAngle: opt('overhangAngle', 45) }
  const results: PrintCheckResult[] = []
  for (const { node, mesh } of targets) {
    const world = worldMesh(node.id, mesh)
    const out = await runJob({
      labelKey: 'jobs.tasks.printCheck',
      labelParams: { name: node.name },
      run: ({ signal, setProgress }) =>
        runInWorker('print.check', { mesh: world, options }, { signal, onProgress: setProgress, transfer: [world.positions.buffer as ArrayBuffer] }),
    })
    if (!out) continue
    useMeshReportStore.getState().set(node.id, mesh, out.quality, out.print)
    results.push({ id: node.id, name: node.name, ...out })
  }
  const bad = results.filter((r) => !r.quality.watertight || r.print.thinSamples > 0 || r.print.overhangRatio > 0.01)
  if (results.length) toast[bad.length ? 'warning' : 'success'](i18n.t(bad.length ? 'meshReport.toastIssues' : 'meshReport.toastOk', { count: bad.length || results.length }))
  return results
}

/**
 * Print 3D › Scale to size: uniformly scales the selection so it fits the target size (mm) and
 * sits it on the build plate (lowest point at Y = 0). One undo step.
 */
export function scaleToSize(target?: [number, number, number]): void {
  const targets = selectedMeshNodes()
  if (!targets.length) return void toast.info(i18n.t('jobs.selectMesh'))
  const size = (target ?? (opt('targetSize', [100, 100, 100]) as [number, number, number])).map((v) => v * MM)
  // Selection bounds in world space.
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const { node, mesh } of targets) {
    const p = worldMesh(node.id, mesh).positions
    for (let i = 0; i < p.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, p[i + a]!)
        max[a] = Math.max(max[a]!, p[i + a]!)
      }
    }
  }
  const extent = [0, 1, 2].map((a) => max[a]! - min[a]!)
  const factor = Math.min(...[0, 1, 2].filter((a) => extent[a]! > 1e-9).map((a) => size[a]! / extent[a]!))
  if (!Number.isFinite(factor) || factor <= 0) return
  const doc = useDocumentStore.getState()
  const scene = doc.history.present.scene
  doc.setGroup({ key: `scaleToSize:${Date.now()}`, labelKey: 'history.scaleToSize' })
  try {
    for (const { node } of targets) {
      const t = node.transform
      const scale = t.scale.map((v) => v * factor) as [number, number, number]
      // Root objects scale about the selection's bottom centre and land on the plate.
      if (!node.parentId) {
        const pivot = [(min[0]! + max[0]!) / 2, min[1]!, (min[2]! + max[2]!) / 2]
        const position = [0, 1, 2].map((a) => pivot[a]! + (t.position[a]! - pivot[a]!) * factor - (a === 1 ? pivot[1]! : 0)) as [number, number, number]
        doc.execute(setTransform(node.id, { scale, position }))
      } else if (scene.nodes[node.id]) doc.execute(setTransform(node.id, { scale }))
    }
  } finally {
    doc.setGroup(null)
  }
  toast.success(i18n.t('print3d.scaled', { size: size.map((v) => Math.round(v / MM)).join(' × ') }))
}

/** Print 3D › Make solid: repair that closes every hole, whatever its size. */
export function makeSolid(): Promise<void> {
  return repairSelection({ maxHoleEdges: 100000 })
}
