/**
 * System notification when a long task ends while ForMax is in the background (B16.3).
 * Uses the web Notification API that Electron maps to the OS (no extra IPC); does
 * nothing when the window has focus, when the user turned it off, or where unsupported.
 */
import { useSettingsStore } from '@/stores/settings-store'

export function notifyDesktop(title: string, body?: string): void {
  try {
    if (typeof Notification === 'undefined' || document.hasFocus()) return
    if (!useSettingsStore.getState().values.systemNotifications) return
    const show = () => {
      const n = new Notification(title, { body, silent: false })
      n.onclick = () => window.focus()
    }
    if (Notification.permission === 'granted') show()
    else if (Notification.permission !== 'denied') void Notification.requestPermission().then((p) => p === 'granted' && show())
  } catch {
    // Notifications are a convenience: never break the task that finished.
  }
}
