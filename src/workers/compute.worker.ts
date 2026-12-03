/// <reference lib="webworker" />
import { TASKS, type WorkerRequest, type WorkerResponse } from './tasks'

/** Generic compute worker: runs one task from TASKS per message. */
const post = (msg: WorkerResponse, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer)

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, task, payload } = event.data
  const fn = TASKS[task] as unknown as (
    p: unknown,
    ctx: { progress: (p: number) => void },
  ) => { result: unknown; transfer?: Transferable[] } | Promise<{ result: unknown; transfer?: Transferable[] }>
  if (!fn) {
    post({ id, type: 'error', message: `Unknown task ${task}` })
    return
  }
  try {
    let last = 0
    const { result, transfer } = await fn(payload, {
      progress: (p) => {
        const now = performance.now()
        if (now - last > 50) {
          last = now
          post({ id, type: 'progress', progress: p })
        }
      },
    })
    post({ id, type: 'result', result }, transfer ?? [])
  } catch (err) {
    post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
