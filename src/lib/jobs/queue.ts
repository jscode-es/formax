import { toast } from '@kivora/nextjs'
import { JobCancelledError, JobQueue, type JobSpec } from '@/core/jobs/job-queue'
import i18n from '@/i18n'
import { useJobsStore } from '@/stores/jobs-store'

/** App-wide job queue. Heavy work (AI, baking, remeshing…) goes through here. */
export const jobQueue = new JobQueue(3) // 3: a long download (local LLM) must not block heavy tasks
jobQueue.subscribe((jobs) => useJobsStore.setState({ jobs }))

interface RunOptions {
  /** Show a toast when the job finishes successfully. */
  notifySuccess?: boolean
}

/**
 * Enqueues a job and reports failures with a toast. Resolves with the result,
 * or `null` when the job was cancelled or failed.
 */
export async function runJob<T>(spec: JobSpec<T>, { notifySuccess = false }: RunOptions = {}): Promise<T | null> {
  const label = i18n.t(spec.labelKey, spec.labelParams ?? {})
  try {
    const result = await jobQueue.enqueue(spec).promise
    if (notifySuccess) toast.success(i18n.t('jobs.finished', { label }))
    return result
  } catch (err) {
    if (!(err instanceof JobCancelledError)) {
      console.error(err)
      toast.error(i18n.t('jobs.failed', { label }))
    }
    return null
  }
}
