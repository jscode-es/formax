import { app } from 'electron'
import * as Sentry from '@sentry/electron/main'
import { SENTRY_DATA_COLLECTION, SENTRY_DSN } from '../../../shared/sentry'

/**
 * Starts crash/error reporting. Must run before the app is ready and before any
 * other `protocol.registerSchemesAsPrivileged` call (Sentry proxies it to keep its
 * own IPC scheme). Renderer events go through here, so `enabled` covers both.
 * Off in development unless FORMAX_SENTRY_DEV=1.
 */
export function initSentry(isDev: boolean): void {
  Sentry.init({
    dsn: SENTRY_DSN,
    enabled: !isDev || process.env.FORMAX_SENTRY_DEV === '1',
    environment: isDev ? 'development' : 'production',
    release: `formax@${app.getVersion()}`,
    dataCollection: SENTRY_DATA_COLLECTION,
  })
}

