import { app, net, shell } from 'electron'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { CDN, cdnPlatform, DOWNLOAD_PAGE } from '../../../shared/cdn/config'
import type { TransferProgress } from '../../../shared/cdn/transfer'
import { readLatest, type UpdateInfo } from '../../../shared/update/version'
import { appLog } from '../logging/app-log'
import { downloadVerified, ensureFreeSpace, isAbort, verifyFile } from './download'

/**
 * App updates from the ForMax CDN (B18.2, ADR 0030). Reads `app/latest.json`; at startup at most
 * once every 24 h (the last answer is reused in between, so a mandatory update keeps being
 * announced), and whenever the user asks from the Help menu. The installer is only downloaded
 * when the user asks for it, and only handed over once its SHA-256 matches.
 */
const AUTO_INTERVAL_MS = 24 * 60 * 60 * 1000

/**
 * Development builds (`npm run dev`) run whatever version package.json says, so update notices
 * make no sense there: the startup check is skipped and an update is never mandatory. Asking
 * from the Help menu still works. `FORMAX_UPDATES_DEV=1` turns the real behaviour on to test it.
 */
const updatesEnabled = () => app.isPackaged || process.env.FORMAX_UPDATES_DEV === '1'
const stateFile = () => path.join(app.getPath('userData'), 'update-check.json')
const platform = () => cdnPlatform(process.platform, process.arch)

interface Saved {
  checkedAt: number
  latest: unknown
}

async function readSaved(): Promise<Saved | null> {
  try {
    const s = JSON.parse(await fsp.readFile(stateFile(), 'utf8')) as Partial<Saved>
    return typeof s.checkedAt === 'number' ? { checkedAt: s.checkedAt, latest: s.latest } : null
  } catch {
    return null
  }
}

/** `auto`: the startup check (throttled, quiet); otherwise the user asked and the CDN is always read. */
export async function checkForUpdate(auto = false): Promise<UpdateInfo> {
  const info = await readUpdate(auto)
  // In development nothing may lock the app behind the update dialog.
  if (!updatesEnabled()) delete info.mandatory
  return info
}

async function readUpdate(auto: boolean): Promise<UpdateInfo> {
  const current = app.getVersion()
  if (auto && !updatesEnabled()) return { current, latest: null, available: false, url: DOWNLOAD_PAGE }
  const saved = auto ? await readSaved() : null
  if (saved && Date.now() - saved.checkedAt < AUTO_INTERVAL_MS && Date.now() >= saved.checkedAt) return readLatest(current, saved.latest, platform())

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await net.fetch(CDN.appLatest, { cache: 'no-store', headers: { 'User-Agent': `ForMax/${current}` }, signal: controller.signal })
    // 404: nothing published yet.
    if (res.status === 404) return { current, latest: null, available: false, url: DOWNLOAD_PAGE }
    if (!res.ok) return { current, latest: null, available: false, url: DOWNLOAD_PAGE, error: `HTTP ${res.status}` }
    const json: unknown = await res.json()
    await fsp.writeFile(stateFile(), JSON.stringify({ checkedAt: Date.now(), latest: json } satisfies Saved), 'utf8').catch(() => {})
    return readLatest(current, json, platform())
  } catch (err) {
    // Offline at startup: what was last known still stands (a mandatory update does not expire).
    const last = auto ? await readSaved() : null
    if (last) return readLatest(current, last.latest, platform())
    return { current, latest: null, available: false, url: DOWNLOAD_PAGE, error: err instanceof Error ? err.message : String(err) }
  } finally {
    clearTimeout(timer)
  }
}

let downloading: AbortController | null = null
/** Last installer downloaded and verified in this session. */
let verifiedFile: string | null = null

/** File name of the installer, taken from its address and stripped of anything that is not a plain name. */
function installerName(url: string, version: string): string {
  const raw = decodeURIComponent(path.posix.basename(new URL(url).pathname))
  const clean = raw.replace(/[^A-Za-z0-9._ ()-]/g, '_').replace(/^\.+/, '')
  return clean || `ForMax-${version}`
}

/**
 * Downloads the installer for this platform to the user's Downloads folder (resumable, verified)
 * and resolves with its path. Rejects when there is no installer for this platform, when the
 * download is cancelled or when it cannot be verified.
 */
export async function downloadUpdate(onProgress: (p: TransferProgress) => void): Promise<string> {
  if (downloading) throw new Error('UPDATE_DOWNLOAD_RUNNING')
  const info = await checkForUpdate(false)
  if (!info.available || !info.download || !info.latest) throw new Error('UPDATE_NO_INSTALLER')
  const dest = path.join(app.getPath('downloads'), installerName(info.download.url, info.latest))
  const controller = new AbortController()
  downloading = controller
  try {
    // Already downloaded (this session or an earlier one) and intact: nothing to do.
    if (!(await verifyFile(dest, info.download, controller.signal))) {
      await ensureFreeSpace(path.dirname(dest), info.download.size, 64 * 1024 * 1024)
      await downloadVerified({ ...info.download, dest, signal: controller.signal, onProgress, fetch: net.fetch as typeof globalThis.fetch })
    }
    verifiedFile = dest
    appLog('info', 'app', `update ${info.latest} downloaded and verified: ${dest}`)
    return dest
  } catch (err) {
    if (!isAbort(err) && !controller.signal.aborted) appLog('warn', 'app', `update download failed: ${err instanceof Error ? err.message : String(err)}`)
    throw err
  } finally {
    downloading = null
  }
}

export function cancelUpdateDownload(): void {
  downloading?.abort()
}

/**
 * Opens the verified installer (Windows, macOS) or shows it in its folder (Linux: an AppImage is
 * replaced by hand). Only ever the file this session downloaded and verified.
 */
export async function openDownloadedUpdate(): Promise<boolean> {
  if (!verifiedFile) return false
  if (process.platform === 'linux') {
    shell.showItemInFolder(verifiedFile)
    return true
  }
  return (await shell.openPath(verifiedFile)) === ''
}
