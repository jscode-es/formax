import { compareMeshes } from '@/geometry/analysis/compare'
import { manifoldBoolean, NotManifoldError, type ManifoldOp } from '@/geometry/boolean/manifold'
import type { PointCloudData } from '@/geometry/points/point-cloud'
import { reconstructSurface, type ReconstructOptions } from '@/geometry/points/reconstruct'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { flatNormals, mergeByDistance, smoothNormals } from '@/geometry/mesh/ops'
import { hardSurface, type StraightenOptions } from '@/geometry/mesh/hard-surface'
import { decimate, generateLods, simplifierReady, type DecimateOptions } from '@/geometry/optimization/decimate'
import { bakeMaps, type BakeOptions } from '@/geometry/bake/bake'
import { transferMaps, type SourceMap, type TransferOptions } from '@/geometry/bake/transfer'
import { printChecks, type PrintCheckOptions } from '@/geometry/print/print-checks'
import { analyzeMesh } from '@/geometry/repair/analyze'
import { voxelRemesh, type VoxelRemeshOptions } from '@/geometry/remesh/voxel-remesh'
import { loopSubdivide } from '@/geometry/modifiers'
import { repairMesh, type RepairOptions } from '@/geometry/repair/repair'
import { packIslands, seamUnwrap, smartUnwrap, type UnwrapOptions } from '@/geometry/uv/unwrap'

/**
 * Tasks that can run inside the compute worker. Pure functions only (no DOM, no Three).
 * Each returns { result, transfer } (or a Promise of it) so large buffers move without copying.
 */
export interface TaskContext {
  progress: (p: number) => void
}

type TaskOutput = { result: unknown; transfer?: Transferable[] }
type TaskFn = (payload: never, ctx: TaskContext) => TaskOutput | Promise<TaskOutput>

const meshTransfer = (m: MeshData): Transferable[] =>
  [m.positions.buffer, m.normals?.buffer, m.uvs?.buffer, m.colors?.buffer, m.seams?.buffer, m.indices.buffer].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer)

export const TASKS = {
  'mesh.smoothNormals': (payload: { mesh: MeshData }) => {
    const mesh = smoothNormals(payload.mesh)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
  'mesh.flatNormals': (payload: { mesh: MeshData }, ctx: TaskContext) => {
    const mesh = flatNormals(payload.mesh, ctx.progress)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
  'mesh.mergeByDistance': (payload: { mesh: MeshData; distance: number }, ctx: TaskContext) => {
    const out = mergeByDistance(payload.mesh, payload.distance, ctx.progress)
    return { result: out, transfer: meshTransfer(out.mesh) }
  },
  /** Hard surface (straighten flat faces, sharp edges, hard normals): returns counts too. */
  'mesh.hardSurface': (payload: { mesh: MeshData; options: Partial<StraightenOptions> & { smoothAngle?: number } }) => {
    const out = hardSurface(payload.mesh, payload.options)
    return { result: out, transfer: meshTransfer(out.mesh) }
  },
  'uv.smartUnwrap': (payload: { mesh: MeshData; options: UnwrapOptions }, ctx: TaskContext) => {
    const mesh = smartUnwrap(payload.mesh, payload.options, ctx.progress)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
  'points.reconstruct': (payload: { cloud: PointCloudData; options: ReconstructOptions }, ctx: TaskContext) => {
    const out = reconstructSurface(payload.cloud, payload.options, ctx.progress)
    return { result: out, transfer: meshTransfer(out.mesh) }
  },
  /** Manifold boolean (B10.7); `notManifold` names an operand that is not closed (0 = A). */
  'mesh.boolean': async (payload: { a: MeshData; others: MeshData[]; op: ManifoldOp }) => {
    try {
      const out = await manifoldBoolean(payload.a, payload.others, payload.op)
      return { result: { mesh: out }, transfer: [out.positions.buffer, out.indices.buffer] as Transferable[] }
    } catch (err) {
      if (err instanceof NotManifoldError) return { result: { notManifold: err.which } }
      throw err
    }
  },
  'mesh.compare': (payload: { original: MeshData; optimized: MeshData }, ctx: TaskContext) => {
    const out = compareMeshes(payload.original, payload.optimized, ctx.progress)
    return { result: out, transfer: [out.distances.buffer as ArrayBuffer] }
  },
  'uv.seamUnwrap': (payload: { mesh: MeshData; options: UnwrapOptions }, ctx: TaskContext) => {
    const mesh = seamUnwrap(payload.mesh, payload.options, ctx.progress)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
  'uv.packIslands': (payload: { mesh: MeshData; options: UnwrapOptions }, ctx: TaskContext) => {
    const mesh = packIslands(payload.mesh, payload.options, ctx.progress)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
  'mesh.decimate': async (payload: { mesh: MeshData; options: DecimateOptions }) => {
    await simplifierReady()
    const out = decimate(payload.mesh, payload.options)
    return { result: out, transfer: meshTransfer(out.mesh) }
  },
  'mesh.lods': async (payload: { mesh: MeshData; levels: number; step: number; options: DecimateOptions }, ctx: TaskContext) => {
    await simplifierReady()
    const out = generateLods(payload.mesh, payload.levels, payload.step, payload.options)
    ctx.progress(1)
    return { result: out, transfer: out.flatMap((l) => meshTransfer(l.mesh)) }
  },
  'mesh.analyze': (payload: { mesh: MeshData }) => ({ result: analyzeMesh(payload.mesh) }),
  'mesh.repair': (payload: { mesh: MeshData; options: RepairOptions }) => {
    const out = repairMesh(payload.mesh, payload.options)
    return { result: { ...out, after: analyzeMesh(out.mesh) }, transfer: meshTransfer(out.mesh) }
  },
  'print.check': (payload: { mesh: MeshData; options: PrintCheckOptions }, ctx: TaskContext) => ({
    result: { quality: analyzeMesh(payload.mesh), print: printChecks(payload.mesh, payload.options, ctx.progress) },
  }),
  'mesh.voxelRemesh': (payload: { mesh: MeshData; options: VoxelRemeshOptions }, ctx: TaskContext) => {
    const out = voxelRemesh(payload.mesh, payload.options, ctx.progress)
    return { result: out, transfer: meshTransfer(out.mesh) }
  },
  /** One level of Loop subdivision (sculpt › Subdivide): ×4 triangles. */
  'mesh.subdivide': (payload: { mesh: MeshData }) => {
    const mesh = loopSubdivide(payload.mesh)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
  'bake.maps': (payload: { low: MeshData; high: MeshData; options: BakeOptions }, ctx: TaskContext) => {
    const out = bakeMaps(payload.low, payload.high, payload.options, ctx.progress)
    return { result: out, transfer: [out.mask.buffer, out.normal?.buffer, out.ao?.buffer].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer) }
  },
  /** Texture transfer (ADR 0035): the source maps repainted on the target's UV layout, one band of rows. */
  'texture.transfer': (payload: { source: MeshData; maps: Record<string, SourceMap>; target: MeshData; options: TransferOptions }, ctx: TaskContext) => {
    const out = transferMaps(payload.source, payload.maps, payload.target, payload.options, ctx.progress)
    return { result: out, transfer: [out.mask.buffer, ...Object.values(out.maps).map((m) => m.buffer)].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer) }
  },
} satisfies Record<string, TaskFn>

export type TaskName = keyof typeof TASKS
export type TaskPayload<N extends TaskName> = Parameters<(typeof TASKS)[N]>[0]
export type TaskResult<N extends TaskName> = Awaited<ReturnType<(typeof TASKS)[N]>>['result']

/** Worker ⇄ main thread protocol. */
export type WorkerRequest = { id: number; task: TaskName; payload: unknown }
export type WorkerResponse =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'result'; result: unknown }
  | { id: number; type: 'error'; message: string }
