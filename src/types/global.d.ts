import type { FormaxApi } from '@shared/types/formax-api'

declare global {
  interface Window {
    /** Undefined when the UI runs in a plain browser (e.g. `next dev` without Electron). */
    formax?: FormaxApi
  }
}

export {}
