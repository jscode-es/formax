/**
 * UV seams (B7.1/B7.2) from the app side. In UV & textures the active mesh shows its seams in
 * red; with the "Mark seam" tool a click toggles the nearest edge, Shift + click marks the
 * shortest path from the last clicked vertex, and Ctrl removes instead. Each click is one undo
 * step. "Unwrap by seams" cuts and flattens the mesh along them (LSCM, in a worker).
 */
import { replaceNodeMesh } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { primaryMesh } from '@/core/project/scene-ops'
import { worldMatrix } from '@/core/project/world'
import { composeTRS } from '@/geometry/mesh/transform'
import { projectFromView } from '@/geometry/uv/project'
import { useViewportStore } from '@/stores/viewport-store'
import type { SeamHit } from '@/engine/viewport/seam-controller'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { edgePath, editSeams, seamsFromIslands, seamSegments } from '@/geometry/uv/seams'
import i18n from '@/i18n'
import { runJob } from '@/lib/jobs/queue'
import { buffers, cloneMesh } from '@/lib/jobs/mesh-jobs'
import { toast } from '@/lib/notify/toast'
import { runInWorker } from '@/lib/jobs/worker-pool'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useSeamStore } from '@/stores/seam-store'
import { useUvStore } from '@/stores/uv-store'
import { islandsOf } from './uv-editor'
import { useToolStore } from '@/stores/tool-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const doc = () => useDocumentStore.getState()
/** Last clicked vertex (start of the next Shift + click path), per mesh data. */
let last: { mesh: MeshData; vertex: number } | null = null

function target(): { nodeId: string; mesh: MeshData; name: string } | null {
  const scene = doc().history.present.scene
  const nodeId = primaryMesh(scene, doc().selection.activeId)
  const node = nodeId ? scene.nodes[nodeId] : undefined
  const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
  return nodeId && mesh && node ? { nodeId, mesh, name: node.name } : null
}

function writeSeams(nodeId: string, mesh: MeshData, seams: Uint32Array): MeshData {
  const next: MeshData = { ...mesh, seams }
  doc().execute(replaceNodeMesh(nodeId, next, 'history.seams'))
  return next
}

function onClick(hit: SeamHit, mods: { shift: boolean; ctrl: boolean }): void {
  const tg = target()
  if (!tg) return
  const path = mods.shift && last?.mesh === tg.mesh ? edgePath(tg.mesh, last.vertex, hit.vertex) : null
  const edges: [number, number][] = path?.length ? path : [[hit.a, hit.b]]
  const mode = mods.ctrl ? 'remove' : path?.length ? 'add' : 'toggle'
  const next = writeSeams(tg.nodeId, tg.mesh, editSeams(tg.mesh, edges, mode))
  last = { mesh: next, vertex: hit.vertex }
}

/** Mesh data the current binding was built from (a new MeshData = new seams or geometry). */
let shown: MeshData | null = null
let shownPick = ''

function sync(): void {
  const tg = useWorkspaceStore.getState().active === 'uv-textures' ? target() : null
  const current = useSeamStore.getState().binding
  if (!tg) {
    shown = null
    if (current) useSeamStore.setState({ binding: null })
    return
  }
  const uv = useUvStore.getState()
  const picked = uv.nodeId === tg.nodeId ? uv.selected : []
  const key = picked.join(',')
  if (current?.nodeId === tg.nodeId && shown === tg.mesh && shownPick === key) return
  shown = tg.mesh
  shownPick = key
  const islands = picked.length ? islandsOf(tg.mesh) : []
  const highlight = Uint32Array.from(picked.flatMap((i) => islands[i]?.tris ?? []))
  useSeamStore.setState({
    binding: {
      nodeId: tg.nodeId,
      positions: tg.mesh.positions,
      indices: tg.mesh.indices,
      segments: seamSegments(tg.mesh),
      marking: () => useWorkspaceStore.getState().active === 'uv-textures' && useToolStore.getState().active['uv-textures'] === 'markSeam',
      ...(highlight.length ? { highlight } : {}),
      onClick,
    },
  })
}

/** UV & textures › Unwrap by seams. */
export async function unwrapBySeams(): Promise<void> {
  const tg = target()
  if (!tg) return void toast.info(t('jobs.selectMesh'))
  if (!tg.mesh.seams?.length) toast.info(t('uv.noSeams'))
  const v = useOptionsStore.getState().values
  const options = { margin: Number(v['uv-textures.islandMargin'] ?? 0.01), rotate: v['uv-textures.rotateIslands'] !== false, angleLimit: Number(v['uv-textures.angleLimit'] ?? 66) }
  const result = await runJob({
    labelKey: 'jobs.tasks.seamUnwrap',
    labelParams: { name: tg.name },
    run: ({ signal, setProgress }) => {
      const copy = cloneMesh(tg.mesh)
      return runInWorker('uv.seamUnwrap', { mesh: copy, options }, { signal, onProgress: setProgress, transfer: buffers(copy) })
    },
  })
  if (!result) return
  const { closedPieces, ...mesh } = result
  doc().execute(replaceNodeMesh(tg.nodeId, mesh, 'jobs.tasks.seamUnwrap'))
  if (closedPieces) toast.info(t('uv.closedPieces', { count: closedPieces }))
  else toast.success(t('uv.seamUnwrapDone', { name: tg.name }))
}

/** Seams along the borders of the current UV islands (to refine an automatic unwrap). */
export function seamsFromUvIslands(): void {
  const tg = target()
  if (!tg) return void toast.info(t('jobs.selectMesh'))
  if (!tg.mesh.uvs) return void toast.info(t('uv.noUvs'))
  const seams = seamsFromIslands(tg.mesh)
  writeSeams(tg.nodeId, tg.mesh, seams)
  toast.success(t('uv.seamsFromIslandsDone', { count: seams.length / 2 }))
}

export function clearSeams(): void {
  const tg = target()
  if (!tg?.mesh.seams?.length) return
  writeSeams(tg.nodeId, tg.mesh, new Uint32Array(0))
}

/** UV & textures › Project from view: UVs from where the viewport camera sees each vertex. */
export function projectSelectionFromView(): void {
  const tg = target()
  if (!tg) return void toast.info(t('jobs.selectMesh'))
  coreEvents.emit('viewport:camera', {
    resolve: (view) => {
      if (!view) return
      const scene = doc().history.present.scene
      const camera = composeTRS({ position: view.position, rotation: view.rotation, scale: [1, 1, 1] })
      const mesh = projectFromView(tg.mesh, worldMatrix(scene, tg.nodeId), camera, !useViewportStore.getState().orthographic)
      doc().execute(replaceNodeMesh(tg.nodeId, mesh, 'history.projectFromView'))
      toast.success(t('uv.projected', { name: tg.name }))
    },
  })
}

/** Mounted once by AppRoot. */
export function installSeamMode(): () => void {
  const unsubs = [
    useWorkspaceStore.subscribe(sync),
    useUvStore.subscribe(sync),
    useDocumentStore.subscribe((s, prev) => {
      if (s.history.present !== prev.history.present || s.selection.activeId !== prev.selection.activeId) sync()
    }),
  ]
  sync()
  return () => {
    unsubs.forEach((u) => u())
    useSeamStore.setState({ binding: null })
  }
}
