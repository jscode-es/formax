/**
 * "Check for updates" (B18.2). Asks the main process for the latest published release and, when
 * there is a newer one, offers to open its download page. Nothing is downloaded or installed on
 * its own, and at startup it only runs when the user turned it on (off by default: ForMax works
 * offline and never depends on the network).
 */
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useSettingsStore } from '@/stores/settings-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

/** `manual`: asked from the menu, so "up to date" and errors are shown too. */
export async function checkUpdates(manual: boolean): Promise<void> {
  const api = window.formax?.app
  if (!api?.checkUpdate) {
    if (manual) toast.info(t('updates.desktopOnly'))
    return
  }
  const info = await api.checkUpdate()
  if (info.available && info.latest) {
    toast.info(t('updates.available', { version: info.latest, current: info.current }), {
      duration: 20000,
      // External links open in the system browser (main window's open handler).
      action: { label: t('updates.download'), onClick: () => void window.open(info.url, '_blank') },
    })
    return
  }
  if (!manual) return
  if (info.error) toast.error(t('updates.failed'), { description: info.error })
  else toast.success(t('updates.upToDate', { version: info.current }))
}

/** At startup, when enabled in Settings. */
export function checkUpdatesOnStart(): void {
  if (useSettingsStore.getState().values.checkUpdatesOnStart) void checkUpdates(false)
}
