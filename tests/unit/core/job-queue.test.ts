import { describe, expect, it } from 'vitest'
import { JobCancelledError, JobQueue, throwIfCancelled } from '@/core/jobs/job-queue'

const deferred = () => {
  let resolve!: (v?: unknown) => void
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('JobQueue', () => {
  it('runs jobs and reports progress', async () => {
    const q = new JobQueue(1)
    const { promise } = q.enqueue({
      labelKey: 'a',
      run: async ({ setProgress }) => {
        setProgress(0.5)
        expect(q.snapshot()[0]!.progress).toBe(0.5)
        return 42
      },
    })
    await expect(promise).resolves.toBe(42)
    expect(q.snapshot()[0]!.status).toBe('done')
  })

  it('respects concurrency', async () => {
    const q = new JobQueue(1)
    const gate = deferred()
    q.enqueue({ labelKey: 'first', run: () => gate.promise })
    q.enqueue({ labelKey: 'second', run: async () => 1 })
    expect(q.snapshot().map((j) => j.status)).toEqual(['running', 'queued'])
    gate.resolve()
    await tick()
    await tick()
    expect(q.snapshot().map((j) => j.status)).toEqual(['done', 'done'])
  })

  it('cancels queued and running jobs', async () => {
    const q = new JobQueue(1)
    const running = q.enqueue({
      labelKey: 'long',
      run: ({ signal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(new JobCancelledError()))),
    })
    const queued = q.enqueue({ labelKey: 'never', run: async () => 1 })
    q.cancel(queued.id)
    q.cancel(running.id)
    await expect(queued.promise).rejects.toBeInstanceOf(JobCancelledError)
    await expect(running.promise).rejects.toBeInstanceOf(JobCancelledError)
    expect(q.snapshot().map((j) => j.status)).toEqual(['cancelled', 'cancelled'])
  })

  it('marks failures with the error message', async () => {
    const q = new JobQueue()
    const { promise } = q.enqueue({ labelKey: 'x', run: async () => Promise.reject(new Error('boom')) })
    await expect(promise).rejects.toThrow('boom')
    expect(q.snapshot()[0]).toMatchObject({ status: 'failed', error: 'boom' })
  })

  it('clears finished jobs and notifies listeners', async () => {
    const q = new JobQueue()
    const seen: number[] = []
    q.subscribe((jobs) => seen.push(jobs.length))
    await q.enqueue({ labelKey: 'x', run: async () => 1 }).promise
    q.clearFinished()
    expect(q.snapshot()).toHaveLength(0)
    expect(seen.at(-1)).toBe(0)
  })

  it('throwIfCancelled', () => {
    const c = new AbortController()
    expect(() => throwIfCancelled(c.signal)).not.toThrow()
    c.abort()
    expect(() => throwIfCancelled(c.signal)).toThrow(JobCancelledError)
  })
})
