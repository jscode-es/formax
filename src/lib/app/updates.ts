/**
 * App updates (B18.2, ADR 0030). The main process reads `app/latest.json` from the ForMax CDN;
 * the Help menu opens the Updates dialog, which shows the result and the release notes.
 *
 * At startup (Settings › "Check for updates at startup", at most once every 24 h): a newer
 * version is a discreet notice; a version below the minimum supported one opens the dialog and
 * keeps it open until the user updates. Offline nothing is said. The installer is only
 * downloaded when the user asks, and only offered once its SHA-256 matches.
 */
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { useSettingsStore } from '@/stores/settings-store'
import { useUpdateStore } from '@/stores/update-store'
import type { UpdateInfo } from '@shared/update/version'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

/** Latest version vs this one; null outside the desktop app. `auto` = the throttled startup check. */
export async function fetchUpdateInfo(auto = false): Promise<UpdateInfo | null> {
  const api = window.formax?.app
  if (!api?.checkUpdate) return null
  const info = await api.checkUpdate(auto)
  // Whoever asks, a mandatory update is remembered: the dialog cannot be closed from then on.
  if (info.mandatory) useUpdateStore.getState().setMandatory(info)
  return info
}

/** From the Help menu (`manual`): opens the Updates dialog, which runs the check. */
export async function checkUpdates(manual: boolean): Promise<void> {
  if (manual) {
    useDialogStore.getState().openHelp('updates')
    return
  }
  const info = await fetchUpdateInfo(true).catch(() => null)
  // At startup only a newer version is worth a word; errors and "up to date" stay quiet.
  if (!info?.available || !info.latest) return
  if (info.mandatory) {
    useDialogStore.getState().openHelp('updates')
    return
  }
  toast.info(t('updates.available', { version: info.latest, current: info.current }), {
    duration: 20000,
    action: { label: t('updates.seeWhatsNew'), onClick: () => useDialogStore.getState().openHelp('updates') },
  })
}

/** At startup, when enabled in Settings. */
export function checkUpdatesOnStart(): void {
  if (useSettingsStore.getState().values.checkUpdatesOnStart) void checkUpdates(false)
}

/** Downloads the installer for this platform (resumable, verified). The dialog shows the progress. */
export async function downloadUpdateInstaller(): Promise<void> {
  const api = window.formax?.app
  const store = useUpdateStore.getState()
  if (!api?.downloadUpdate || store.download.kind === 'downloading') return
  store.setDownload({ kind: 'downloading', progress: null })
  const off = api.onUpdateProgress((progress) => {
    if (useUpdateStore.getState().download.kind === 'downloading') useUpdateStore.getState().setDownload({ kind: 'downloading', progress })
  })
  let cancelled = false
  cancelRunning = () => {
    cancelled = true
    api.cancelUpdateDownload()
  }
  try {
    await api.downloadUpdate()
    useUpdateStore.getState().setDownload({ kind: 'ready' })
  } catch {
    // Cancelled by the user: back to the start, the part stays on disk to continue later.
    useUpdateStore.getState().setDownload(cancelled ? { kind: 'idle' } : { kind: 'failed' })
  } finally {
    off()
    cancelRunning = null
  }
}

let cancelRunning: (() => void) | null = null

export function cancelUpdateInstaller(): void {
  cancelRunning?.()
}

/** Opens the downloaded installer (Windows, macOS) or shows it in its folder (Linux). */
export async function openUpdateInstaller(): Promise<void> {
  const ok = await window.formax?.app.openDownloadedUpdate().catch(() => false)
  if (!ok) useUpdateStore.getState().setDownload({ kind: 'failed' })
}
