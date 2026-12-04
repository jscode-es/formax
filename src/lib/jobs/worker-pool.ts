import { JobCancelledError } from '@/core/jobs/job-queue'
import { setting } from '@/stores/settings-store'
import type { TaskName, TaskPayload, TaskResult, WorkerResponse } from '@/workers/tasks'

/**
 * Pool of compute workers (src/workers/compute.worker.ts). One task per worker at a time;
 * cancelling a task terminates its worker and spawns a fresh one.
 */
interface Slot {
  worker: Worker
  busy: boolean
}

/** Settings › Performance › workers (0 = automatic: cores − 1, at most 4). */
const poolSize = (): number => {
  const chosen = setting('workers')
  if (chosen > 0) return chosen
  return typeof navigator !== 'undefined' ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)) : 1
}
const slots: Slot[] = []
const waiting: ((slot: Slot) => void)[] = []
let nextId = 1

const spawn = (): Worker => new Worker(new URL('../../workers/compute.worker.ts', import.meta.url), { type: 'module' })

function acquire(): Promise<Slot> {
  const free = slots.find((s) => !s.busy)
  if (free) {
    free.busy = true
    return Promise.resolve(free)
  }
  if (slots.length < poolSize()) {
    const slot = { worker: spawn(), busy: true }
    slots.push(slot)
    return Promise.resolve(slot)
  }
  return new Promise((resolve) => waiting.push(resolve))
}

function release(slot: Slot): void {
  const next = waiting.shift()
  if (next) next(slot)
  else slot.busy = false
}

export interface RunOptions {
  signal?: AbortSignal
  onProgress?: (p: number) => void
  transfer?: Transferable[]
}

export async function runInWorker<N extends TaskName>(task: N, payload: TaskPayload<N>, opts: RunOptions = {}): Promise<TaskResult<N>> {
  if (opts.signal?.aborted) throw new JobCancelledError()
  const slot = await acquire()
  const id = nextId++

  return new Promise<TaskResult<N>>((resolve, reject) => {
    const cleanup = () => {
      slot.worker.removeEventListener('message', onMessage)
      slot.worker.removeEventListener('error', onError)
      opts.signal?.removeEventListener('abort', onAbort)
    }
    const onMessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data
      if (msg.id !== id) return
      if (msg.type === 'progress') return opts.onProgress?.(msg.progress)
      cleanup()
      release(slot)
      if (msg.type === 'result') resolve(msg.result as TaskResult<N>)
      else reject(new Error(msg.message))
    }
    const onError = (e: ErrorEvent) => {
      cleanup()
      slot.worker.terminate()
      slot.worker = spawn()
      release(slot)
      reject(new Error(e.message || 'Worker error'))
    }
    const onAbort = () => {
      cleanup()
      slot.worker.terminate()
      slot.worker = spawn()
      release(slot)
      reject(new JobCancelledError())
    }
    slot.worker.addEventListener('message', onMessage)
    slot.worker.addEventListener('error', onError)
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    slot.worker.postMessage({ id, task, payload }, opts.transfer ?? [])
  })
}
