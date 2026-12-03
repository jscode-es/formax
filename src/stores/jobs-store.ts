import { create } from 'zustand'

export interface Job {
  id: string
  labelKey: string
  /** 0..1, or null when indeterminate. */
  progress: number | null
}

interface JobsState {
  jobs: Job[]
}

/** Background jobs (AI generation, baking, remeshing…). Filled by src/core/jobs. */
export const useJobsStore = create<JobsState>(() => ({ jobs: [] }))
