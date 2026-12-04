/**
 * The app's toast (B16.3): same API as Kivora's (sonner), but every success, error,
 * warning and info message is also kept in the notification history (status-bar bell).
 * Loading toasts are not recorded; their final state is (sonner updates by id).
 * Import `toast` from here, never from '@kivora/nextjs'.
 */
import { toast as base } from '@kivora/nextjs'
import { useNotificationStore, type NotificationLevel } from '@/stores/notification-store'

type Base = typeof base
type Message = Parameters<Base['success']>[0]
type Options = Parameters<Base['success']>[1]

const text = (value: unknown): string | null => (typeof value === 'string' || typeof value === 'number' ? String(value) : null)

function record(level: NotificationLevel, message: Message, options?: Options): void {
  const msg = text(typeof message === 'function' ? null : message)
  if (!msg) return
  const description = text(options?.description)
  useNotificationStore.getState().add({ level, message: msg, ...(description ? { description } : {}) })
}

const wrap =
  (level: NotificationLevel, fn: Base['success']): Base['success'] =>
  (message, options) => {
    record(level, message, options)
    return fn(message, options)
  }

export const toast: Base = Object.assign((message: Message, options?: Options) => base(message, options), base, {
  success: wrap('success', base.success),
  error: wrap('error', base.error),
  warning: wrap('warning', base.warning),
  info: wrap('info', base.info),
})
