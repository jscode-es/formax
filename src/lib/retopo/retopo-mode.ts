/**
 * Manual retopology (B10.3) from the app side. In Retopology, with a manual tool, the selected
 * mesh is the reference and a new mesh "<name> retopo" is built on top of it:
 * - Draw quads: 4 clicks on the surface make a quad (Shift on the 3rd click makes a triangle);
 *   clicks near an existing vertex reuse it; Ctrl + click drops the corners clicked so far.
 * - Relax: a click evens out the new vertices around the cursor and glues them back on.
 * - Snap to surface: a click projects the whole new mesh onto the reference.
 * - Quad strip: dragging a border edge grows a new quad from it.
 * Every face and every relax is one undo step.
 */
import { addSiblingMesh, replaceNodeMesh } from '@/core/commands/scene-commands'
import { newId } from '@/core/project/factory'
import { primaryMesh } from '@/core/project/scene-ops'
import type { RetopoClick, RetopoTool } from '@/engine/viewport/retopo-controller'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { addFace, mirrorCorners, projectOnto, ReferenceSurface, relax, stripCorners, vertexNear, type Corner, type V3 } from '@/geometry/retopo/retopo'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useRetopoStore } from '@/stores/retopo-store'
import { useToolStore } from '@/stores/tool-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const doc = () => useDocumentStore.getState()
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`retopology.${key}`] as T | undefined) ?? fallback
const TOOLS: readonly RetopoTool[] = ['drawQuads', 'strip', 'relax', 'snapToSurface', 'tweak']

/** Retopo node made for each reference node in this session. */
const retopoOf = new Map<string, string>()
let ref: { nodeId: string; mesh: MeshData; surface: ReferenceSurface; size: number } | null = null
let corners: { corner: Corner; position: V3; normal: V3 }[] = []

function tool(): RetopoTool | null {
  if (useWorkspaceStore.getState().active !== 'retopology') return null
  const id = useToolStore.getState().active.retopology
  return (TOOLS as readonly string[]).includes(id ?? '') ? (id as RetopoTool) : null
}

function retopoMesh(): { nodeId: string; mesh: MeshData } | null {
  if (!ref) return null
  const id = retopoOf.get(ref.nodeId)
  const scene = doc().history.present.scene
  const node = id ? scene.nodes[id] : undefined
  const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
  return id && mesh ? { nodeId: id, mesh } : null
}

function publish(): void {
  if (!ref || !tool()) return void useRetopoStore.setState({ binding: null })
  const r = retopoMesh()
  useRetopoStore.setState({
    binding: {
      refNodeId: ref.nodeId,
      refPositions: ref.mesh.positions,
      refIndices: ref.mesh.indices,
      retopo: r ? { positions: r.mesh.positions, indices: r.mesh.indices } : null,
      pending: corners.map((c) => c.position),
      tool,
      xray: opt('xray', true),
      radiusPx: () => 60,
      onClick,
      onMove,
      onStrip,
    },
  })
}

function boundsSize(mesh: MeshData): number {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, mesh.positions[i + a]!)
      hi[a] = Math.max(hi[a]!, mesh.positions[i + a]!)
    }
  }
  return isFinite(lo[0]!) ? Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) || 1 : 1
}

function sync(): void {
  if (!tool()) {
    corners = []
    if (useRetopoStore.getState().binding) useRetopoStore.setState({ binding: null })
    return
  }
  const scene = doc().history.present.scene
  const selected = primaryMesh(scene, doc().selection.activeId)
  // Selecting the retopo mesh itself keeps working on it; another mesh becomes the reference.
  const isRetopo = !!selected && [...retopoOf.values()].includes(selected)
  const nodeId = isRetopo ? (ref?.nodeId ?? null) : selected
  const node = nodeId ? scene.nodes[nodeId] : undefined
  const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
  if (!nodeId || !mesh) {
    ref = null
    corners = []
    return void useRetopoStore.setState({ binding: null })
  }
  if (!ref || ref.nodeId !== nodeId || ref.mesh !== mesh) {
    if (ref?.nodeId !== nodeId) corners = []
    ref = { nodeId, mesh, surface: new ReferenceSurface(mesh.positions, mesh.indices), size: boundsSize(mesh) }
  }
  publish()
}

function writeRetopo(mesh: MeshData): void {
  if (!ref) return
  const existing = retopoMesh()
  if (existing) return void doc().execute(replaceNodeMesh(existing.nodeId, mesh, 'history.retopoEdit'))
  const id = newId('node')
  retopoOf.set(ref.nodeId, id)
  const name = `${doc().history.present.scene.nodes[ref.nodeId]?.name ?? 'Mesh'} retopo`
  // Keep the reference selected so clicks keep landing on it.
  const { selectAfter: _keepSelection, ...cmd } = addSiblingMesh(ref.nodeId, mesh, name, id)
  doc().execute(cmd)
}

function onClick(click: RetopoClick, mods: { shift: boolean; ctrl: boolean }): void {
  if (!ref) return
  const which = tool()
  const offset = Math.max(0, opt('snapOffset', 0.001))
  const r = retopoMesh()
  if (which === 'snapToSurface') {
    if (!r) return void toast.info(t('retopo.nothingYet'))
    return writeRetopo({ ...r.mesh, positions: projectOnto(r.mesh.positions, ref.surface, offset, ref.size) })
  }
  if (which === 'relax') {
    if (!r || !click.point) return
    const only = new Set<number>()
    const [x, y, z] = click.point
    for (let v = 0; v < r.mesh.positions.length / 3; v++) {
      if (Math.hypot(r.mesh.positions[v * 3]! - x, r.mesh.positions[v * 3 + 1]! - y, r.mesh.positions[v * 3 + 2]! - z) <= click.radius) only.add(v)
    }
    if (only.size) writeRetopo(relax(r.mesh, ref.surface, { iterations: 3, strength: 0.5, offset, maxDist: ref.size, only }))
    return
  }
  // Draw quads.
  if (mods.ctrl) {
    corners = []
    return publish()
  }
  let entry: (typeof corners)[number] | null = null
  if (click.vertex !== null && r) {
    const p = r.mesh.positions
    const pos: V3 = [p[click.vertex * 3]!, p[click.vertex * 3 + 1]!, p[click.vertex * 3 + 2]!]
    entry = { corner: { vertex: click.vertex }, position: pos, normal: ref.surface.closest(pos, ref.size)?.normal ?? click.normal ?? [0, 1, 0] }
  } else if (click.point && click.normal) {
    const n = click.normal
    const pos: V3 = [click.point[0] + n[0] * offset, click.point[1] + n[1] * offset, click.point[2] + n[2] * offset]
    entry = { corner: { position: pos }, position: pos, normal: n }
  }
  if (!entry) return
  corners.push(entry)
  if (corners.length === 4 || (corners.length === 3 && mods.shift)) {
    const up: V3 = [0, 0, 0]
    for (const c of corners) for (let a = 0; a < 3; a++) up[a] = up[a]! + c.normal[a]!
    let next = addFace(r?.mesh ?? null, corners.map((c) => c.corner), up)
    // Symmetry: the mirrored face too (its corners are taken in the grown mesh, so shared edges weld).
    if (next && opt('retopoSymmetry', false)) {
      const tol = ref.size * 1e-4
      const mirrored = mirrorCorners(next, corners.map((c) => remapCorner(c.corner, r?.mesh ?? null, next!)), tol)
      if (mirrored) next = addFace(next, mirrored, [-up[0], up[1], up[2]]) ?? next
    }
    corners = []
    if (next) writeRetopo(next)
    else toast.info(t('retopo.repeatedCorner'))
  }
  publish()
}

/** A corner of the old mesh expressed in the grown mesh (new points became vertices there). */
function remapCorner(c: Corner, before: MeshData | null, after: MeshData): Corner {
  if ('vertex' in c) return c
  const v = vertexNear(after.positions, c.position, 1e-9)
  return v >= 0 && (!before || v >= before.positions.length / 3) ? { vertex: v } : c
}

/** "Move vertex": the dragged vertex (and its mirror with symmetry) lands on the surface. */
function onMove(vertex: number, point: V3, normal: V3): void {
  const r = retopoMesh()
  if (!ref || !r) return
  const offset = Math.max(0, opt('snapOffset', 0.001))
  const p = Float32Array.from(r.mesh.positions)
  const old: V3 = [p[vertex * 3]!, p[vertex * 3 + 1]!, p[vertex * 3 + 2]!]
  const placed: V3 = [point[0] + normal[0] * offset, point[1] + normal[1] * offset, point[2] + normal[2] * offset]
  p.set(placed, vertex * 3)
  if (opt('retopoSymmetry', false)) {
    const tol = ref.size * 1e-4
    const mirror = Math.abs(old[0]) > tol ? vertexNear(r.mesh.positions, [-old[0], old[1], old[2]], tol) : -1
    if (mirror >= 0 && mirror !== vertex) p.set([-placed[0], placed[1], placed[2]], mirror * 3)
    // A vertex on the plane stays on it.
    if (Math.abs(old[0]) <= tol) p[vertex * 3] = 0
  }
  const { normals: _stale, ...rest } = r.mesh
  writeRetopo({ ...rest, positions: p })
}

/** "Quad strip": a new quad grown from a border edge (and its mirror with symmetry). */
function onStrip(a: number, b: number, delta: V3): void {
  const r = retopoMesh()
  if (!ref || !r) return
  const offset = Math.max(0, opt('snapOffset', 0.001))
  const strip = stripCorners(r.mesh, a, b, delta, ref.surface, offset, ref.size)
  if (!strip) return
  let next = addFace(r.mesh, strip.corners, strip.up)
  if (next && opt('retopoSymmetry', false)) {
    const tol = ref.size * 1e-4
    const mirrored = mirrorCorners(next, strip.corners.map((c) => remapCorner(c, r.mesh, next!)), tol)
    if (mirrored) next = addFace(next, mirrored, [-strip.up[0], strip.up[1], strip.up[2]]) ?? next
  }
  if (next) writeRetopo(next)
  else toast.info(t('retopo.repeatedCorner'))
}

/** Mounted once by AppRoot. */
export function installRetopoMode(): () => void {
  const unsubs = [
    useWorkspaceStore.subscribe(sync),
    useToolStore.subscribe(sync),
    useOptionsStore.subscribe((s, prev) => {
      if (s.values['retopology.xray'] !== prev.values['retopology.xray']) publish()
    }),
    useDocumentStore.subscribe((s, prev) => {
      if (s.history.present !== prev.history.present || s.selection.activeId !== prev.selection.activeId) sync()
    }),
  ]
  sync()
  return () => {
    unsubs.forEach((u) => u())
    useRetopoStore.setState({ binding: null })
  }
}
