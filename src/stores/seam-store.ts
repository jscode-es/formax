import { create } from 'zustand'
import type { SeamBinding } from '@/engine/viewport/seam-controller'

/** UV seams shown in the viewport (UV & textures workspace): the binding handed to the engine. */
export const useSeamStore = create<{ binding: SeamBinding | null }>(() => ({ binding: null }))
