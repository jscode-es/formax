import { create } from 'zustand'
import type { JobInfo } from '@/core/jobs/job-queue'

interface JobsState {
  jobs: JobInfo[]
  panelOpen: boolean
  setPanelOpen: (open: boolean) => void
}

/** Mirror of the app job queue (src/lib/jobs/queue.ts) for React. */
export const useJobsStore = create<JobsState>((set) => ({
  jobs: [],
  panelOpen: false,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
}))

export const isActive = (j: JobInfo) => j.status === 'queued' || j.status === 'running'
