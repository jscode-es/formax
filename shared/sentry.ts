/**
 * Shared Sentry settings for the main and renderer processes (ADR 0029).
 * The DSN is not a secret: it only allows sending events to this project.
 */
export const SENTRY_DSN =
  'https://7ef25a8d6b8ba4a041061cb365f60f80@o4512554516480000.ingest.de.sentry.io/4512554527227984'

/** Never send user identity (IP, ids); the activity log and bug reports cover the rest. */
export const SENTRY_DATA_COLLECTION = { userInfo: false } as const
