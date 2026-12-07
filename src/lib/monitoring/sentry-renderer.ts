import * as Sentry from '@sentry/electron/renderer'
import { SENTRY_DATA_COLLECTION, SENTRY_DSN } from '@shared/sentry'

let started = false

/** Renderer side of Sentry (ADR 0029). No-op outside Electron (plain `next dev` in a browser). */
export function initRendererSentry(): void {
  if (started || typeof window === 'undefined' || !('formax' in window)) return
  started = true
  Sentry.init({ dsn: SENTRY_DSN, dataCollection: SENTRY_DATA_COLLECTION })
}
