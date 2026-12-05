/**
 * "Check for updates" (B18.2). Asks the main process for the latest published release; the Help
 * menu opens the Updates dialog, which shows the result (and the release notes). Nothing is
 * downloaded or installed on its own, and at startup it only runs when the user turned it on (off
 * by default: ForMax works offline and never depends on the network).
 */
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { useSettingsStore } from '@/stores/settings-store'
import type { UpdateInfo } from '@shared/update/version'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

/** Latest release vs this version; null outside the desktop app. */
export async function fetchUpdateInfo(): Promise<UpdateInfo | null> {
  const api = window.formax?.app
  if (!api?.checkUpdate) return null
  return api.checkUpdate()
}

/** From the Help menu (`manual`): opens the Updates dialog, which runs the check. */
export async function checkUpdates(manual: boolean): Promise<void> {
  if (manual) {
    useDialogStore.getState().openHelp('updates')
    return
  }
  const info = await fetchUpdateInfo().catch(() => null)
  // At startup only a newer version is worth a word; errors and "up to date" stay quiet.
  if (!info?.available || !info.latest) return
  toast.info(t('updates.available', { version: info.latest, current: info.current }), {
    duration: 20000,
    action: { label: t('updates.seeWhatsNew'), onClick: () => useDialogStore.getState().openHelp('updates') },
  })
}

/** At startup, when enabled in Settings. */
export function checkUpdatesOnStart(): void {
  if (useSettingsStore.getState().values.checkUpdatesOnStart) void checkUpdates(false)
}
