import { create } from 'zustand'

/** UV editor selection: island indices of `nodeId`'s mesh (ignored once another object is active). */
interface UvState {
  nodeId: string | null
  selected: number[]
}

export const useUvStore = create<UvState>(() => ({ nodeId: null, selected: [] }))
