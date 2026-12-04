import { create } from 'zustand'
import type { RetopoBinding } from '@/engine/viewport/retopo-controller'

/** Manual retopology session handed to the viewport (Retopology workspace). */
export const useRetopoStore = create<{ binding: RetopoBinding | null }>(() => ({ binding: null }))
