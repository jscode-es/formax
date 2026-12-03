import { useSyncExternalStore } from 'react'
import type { FormaxApi } from '@shared/types/formax-api'

const subscribe = () => () => {}
const getSnapshot = (): FormaxApi | null => window.formax ?? null
const getServerSnapshot = (): FormaxApi | null => null

/** Electron bridge exposed by the preload; null in a plain browser or during prerender. */
export function useFormaxApi(): FormaxApi | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
