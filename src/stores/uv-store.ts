import { create } from 'zustand'

/** UV editor selection: island indices of `nodeId`'s mesh (ignored once another object is active). */
interface UvState {
  nodeId: string | null
  selected: number[]
  /** Show the colour map under the layout. */
  showTexture: boolean
}

export const useUvStore = create<UvState>(() => ({ nodeId: null, selected: [], showTexture: true }))
