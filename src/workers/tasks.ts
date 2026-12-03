import type { MeshData } from '@/geometry/mesh/mesh-data'
import { flatNormals, mergeByDistance, smoothNormals } from '@/geometry/mesh/ops'
import { packIslands, smartUnwrap, type UnwrapOptions } from '@/geometry/uv/unwrap'

/**
 * Tasks that can run inside the compute worker. Pure functions only (no DOM, no Three).
 * Each returns { result, transfer } so large buffers move without copying.
 */
export interface TaskContext {
  progress: (p: number) => void
}

type TaskFn = (payload: never, ctx: TaskContext) => { result: unknown; transfer?: Transferable[] }

const meshTransfer = (m: MeshData): Transferable[] =>
  [m.positions.buffer, m.normals?.buffer, m.uvs?.buffer, m.indices.buffer].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer)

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
  'uv.smartUnwrap': (payload: { mesh: MeshData; options: UnwrapOptions }, ctx: TaskContext) => {
    const mesh = smartUnwrap(payload.mesh, payload.options, ctx.progress)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
  'uv.packIslands': (payload: { mesh: MeshData; options: UnwrapOptions }, ctx: TaskContext) => {
    const mesh = packIslands(payload.mesh, payload.options, ctx.progress)
    return { result: mesh, transfer: meshTransfer(mesh) }
  },
} satisfies Record<string, TaskFn>

export type TaskName = keyof typeof TASKS
export type TaskPayload<N extends TaskName> = Parameters<(typeof TASKS)[N]>[0]
export type TaskResult<N extends TaskName> = ReturnType<(typeof TASKS)[N]>['result']

/** Worker ⇄ main thread protocol. */
export type WorkerRequest = { id: number; task: TaskName; payload: unknown }
export type WorkerResponse =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'result'; result: unknown }
  | { id: number; type: 'error'; message: string }
