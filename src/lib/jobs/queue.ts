import { notifyDesktop } from '@/lib/notify/desktop'
import { errorText, log } from '@/lib/logging/logger'
import { toast } from '@/lib/notify/toast'
import { JobCancelledError, JobQueue, type JobSpec } from '@/core/jobs/job-queue'
import i18n from '@/i18n'
import { useJobsStore } from '@/stores/jobs-store'

/** App-wide job queue. Heavy work (AI, baking, remeshing…) goes through here. */
export const jobQueue = new JobQueue(3) // 3: a long download (local LLM) must not block heavy tasks
jobQueue.subscribe((jobs) => useJobsStore.setState({ jobs }))

interface RunOptions {
  /** Show a toast when the job finishes successfully. */
  notifySuccess?: boolean
  /** System notification on success for long jobs (off when the caller sends a better one after its own step). */
  desktopOnSuccess?: boolean
}

/** Jobs shorter than this do not raise a system notification. */
const DESKTOP_MIN_MS = 10_000

/**
 * Enqueues a job and reports failures with a toast. Resolves with the result,
 * or `null` when the job was cancelled or failed.
 */
export async function runJob<T>(spec: JobSpec<T>, { notifySuccess = false, desktopOnSuccess = true }: RunOptions = {}): Promise<T | null> {
  const label = i18n.t(spec.labelKey, spec.labelParams ?? {})
  const started = Date.now()
  const took = () => `${((Date.now() - started) / 1000).toFixed(1)} s`
  log('info', 'job', `Started: ${label}`)
  // Long tasks (AI, baking, remeshing…) also tell the OS when the user is in another window.
  const desktop = (key: string) => Date.now() - started >= DESKTOP_MIN_MS && notifyDesktop(i18n.t(key, { label }))
  try {
    const result = await jobQueue.enqueue(spec).promise
    log('info', 'job', `Finished: ${label} (${took()})`)
    if (notifySuccess) toast.success(i18n.t('jobs.finished', { label }))
    if (desktopOnSuccess) desktop('jobs.finished')
    return result
  } catch (err) {
    if (err instanceof JobCancelledError) log('info', 'job', `Cancelled: ${label} (${took()})`)
    else log('error', 'job', `Failed: ${label} (${took()}): ${errorText(err)}`, err instanceof Error ? err.stack : undefined)
    if (!(err instanceof JobCancelledError)) {
      console.error(err)
      toast.error(i18n.t('jobs.failed', { label }))
      desktop('jobs.failed')
    }
    return null
  }
}
