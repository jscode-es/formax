/**
 * Background job queue (pure TS). Runs async tasks with limited concurrency,
 * progress reporting and cancellation via AbortSignal. UI-agnostic: the app
 * mirrors `snapshot()` into a store.
 */
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface JobInfo {
  id: string
  labelKey: string
  labelParams?: Record<string, string | number>
  status: JobStatus
  /** 0..1, or null when indeterminate. */
  progress: number | null
  error?: string
  createdAt: number
  startedAt?: number
  finishedAt?: number
}

export interface JobContext {
  signal: AbortSignal
  setProgress: (progress: number | null) => void
}

export interface JobSpec<T> {
  labelKey: string
  labelParams?: Record<string, string | number>
  run: (ctx: JobContext) => Promise<T>
}

export class JobCancelledError extends Error {
  constructor() {
    super('Job cancelled')
    this.name = 'JobCancelledError'
  }
}

interface Entry {
  info: JobInfo
  spec: JobSpec<unknown>
  controller: AbortController
  resolve: (value: unknown) => void
  reject: (reason: unknown) => void
}

let seq = 0

export class JobQueue {
  private entries: Entry[] = []
  private listeners = new Set<(jobs: JobInfo[]) => void>()
  private snapshotCache: JobInfo[] = []

  constructor(
    private readonly concurrency = 2,
    /** Finished jobs kept for display. */
    private readonly historyLimit = 30,
  ) {}

  enqueue<T>(spec: JobSpec<T>): { id: string; promise: Promise<T> } {
    const id = `job_${Date.now().toString(36)}_${(seq++).toString(36)}`
    let resolve!: (v: unknown) => void
    let reject!: (r: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res as (v: unknown) => void
      reject = rej
    })
    this.entries.push({
      info: { id, labelKey: spec.labelKey, labelParams: spec.labelParams, status: 'queued', progress: null, createdAt: Date.now() },
      spec: spec as JobSpec<unknown>,
      controller: new AbortController(),
      resolve,
      reject,
    })
    this.changed()
    this.pump()
    return { id, promise }
  }

  cancel(id: string): void {
    const e = this.entries.find((x) => x.info.id === id)
    if (!e || (e.info.status !== 'queued' && e.info.status !== 'running')) return
    e.controller.abort()
    if (e.info.status === 'queued') this.finish(e, 'cancelled', undefined, new JobCancelledError())
    // Running jobs finish when their task observes the signal (or rejects).
  }

  cancelAll(): void {
    for (const e of [...this.entries]) this.cancel(e.info.id)
  }

  clearFinished(): void {
    this.entries = this.entries.filter((e) => e.info.status === 'queued' || e.info.status === 'running')
    this.changed()
  }

  snapshot(): JobInfo[] {
    return this.snapshotCache
  }

  subscribe(listener: (jobs: JobInfo[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private pump(): void {
    const running = this.entries.filter((e) => e.info.status === 'running').length
    const free = this.concurrency - running
    if (free <= 0) return
    for (const e of this.entries.filter((x) => x.info.status === 'queued').slice(0, free)) this.start(e)
  }

  private start(e: Entry): void {
    e.info = { ...e.info, status: 'running', startedAt: Date.now() }
    this.changed()
    const ctx: JobContext = {
      signal: e.controller.signal,
      setProgress: (p) => {
        if (e.info.status !== 'running') return
        e.info = { ...e.info, progress: p === null ? null : Math.min(1, Math.max(0, p)) }
        this.changed()
      },
    }
    e.spec
      .run(ctx)
      .then((value) => {
        if (e.controller.signal.aborted) this.finish(e, 'cancelled', undefined, new JobCancelledError())
        else this.finish(e, 'done', value)
      })
      .catch((err: unknown) => {
        if (e.controller.signal.aborted) this.finish(e, 'cancelled', undefined, new JobCancelledError())
        else this.finish(e, 'failed', undefined, err)
      })
  }

  private finish(e: Entry, status: JobStatus, value?: unknown, error?: unknown): void {
    e.info = {
      ...e.info,
      status,
      progress: status === 'done' ? 1 : e.info.progress,
      finishedAt: Date.now(),
      ...(status === 'failed' ? { error: error instanceof Error ? error.message : String(error) } : {}),
    }
    if (status === 'done') e.resolve(value)
    else e.reject(error)
    // Trim old finished jobs.
    const finished = this.entries.filter((x) => x.info.status !== 'queued' && x.info.status !== 'running')
    if (finished.length > this.historyLimit) {
      const drop = new Set(finished.slice(0, finished.length - this.historyLimit))
      this.entries = this.entries.filter((x) => !drop.has(x))
    }
    this.changed()
    this.pump()
  }

  private changed(): void {
    this.snapshotCache = this.entries.map((e) => e.info)
    for (const l of this.listeners) l(this.snapshotCache)
  }
}

/** Throws JobCancelledError if the signal is aborted (call between chunks of work). */
export function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new JobCancelledError()
}
