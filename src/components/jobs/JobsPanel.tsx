'use client'

import { CircleAlert, CircleCheck, CircleSlash, Clock, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Empty, EmptyDescription, Icon, Progress, Spinner } from '@kivora/nextjs'
import type { JobInfo } from '@/core/jobs/job-queue'
import { jobQueue } from '@/lib/jobs/queue'
import { isActive, useJobsStore } from '@/stores/jobs-store'

function JobRow({ job }: { job: JobInfo }) {
  const { t } = useTranslation()
  const label = t(job.labelKey, job.labelParams ?? {})
  const active = isActive(job)
  const icon =
    job.status === 'running' ? null : job.status === 'queued' ? Clock : job.status === 'done' ? CircleCheck : job.status === 'failed' ? CircleAlert : CircleSlash

  return (
    <div className={`job-row status-${job.status}`}>
      <span className="job-icon">{icon ? <Icon icon={icon} size={14} /> : <Spinner size="sm" variant="primary" />}</span>
      <div className="job-body">
        <div className="job-title">
          <span>{label}</span>
          <span className="job-status">
            {job.status === 'running' && job.progress !== null ? `${Math.round(job.progress * 100)} %` : t(`jobs.status.${job.status}`)}
          </span>
        </div>
        {job.status === 'running' && <Progress size="sm" value={job.progress === null ? undefined : job.progress * 100} />}
        {job.error && <p className="job-error">{job.error}</p>}
      </div>
      {active && (
        <Button variant="ghost" size="icon" className="icon-button" aria-label={t('jobs.cancel')} onClick={() => jobQueue.cancel(job.id)}>
          <Icon icon={X} size={13} />
        </Button>
      )}
    </div>
  )
}

/** List of background jobs (shown in the status bar popover). */
export function JobsPanel() {
  const { t } = useTranslation()
  const jobs = useJobsStore((s) => s.jobs)
  const hasFinished = jobs.some((j) => !isActive(j))
  const hasActive = jobs.some(isActive)

  return (
    <div className="jobs-panel">
      <div className="jobs-header">
        <strong>{t('menu.jobQueue')}</strong>
        <div className="jobs-actions">
          {hasActive && (
            <Button variant="ghost" size="sm" onClick={() => jobQueue.cancelAll()}>
              {t('jobs.cancelAll')}
            </Button>
          )}
          {hasFinished && (
            <Button variant="ghost" size="sm" onClick={() => jobQueue.clearFinished()}>
              {t('jobs.clear')}
            </Button>
          )}
        </div>
      </div>
      {jobs.length === 0 ? (
        <Empty size="sm">
          <EmptyDescription>{t('jobs.empty')}</EmptyDescription>
        </Empty>
      ) : (
        <div className="jobs-list">
          {[...jobs].reverse().map((j) => (
            <JobRow key={j.id} job={j} />
          ))}
        </div>
      )}
    </div>
  )
}
