import { app, net } from 'electron'
import { readRelease, RELEASES_API, RELEASES_PAGE, type UpdateInfo } from '../../../shared/update/version'

/**
 * Asks GitHub for the latest ForMax release (B18.2). Only runs when the user asks (menu) or has
 * turned on "check at startup" (off by default): the app never needs the network to work. It
 * downloads nothing; the renderer offers to open the release page.
 */
export async function checkForUpdate(): Promise<UpdateInfo> {
  const current = app.getVersion()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await net.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': `ForMax/${current}` }, signal: controller.signal })
    // 404: no published release yet.
    if (res.status === 404) return { current, latest: null, available: false, url: RELEASES_PAGE }
    if (!res.ok) return { current, latest: null, available: false, url: RELEASES_PAGE, error: `HTTP ${res.status}` }
    return readRelease(current, await res.json())
  } catch (err) {
    return { current, latest: null, available: false, url: RELEASES_PAGE, error: err instanceof Error ? err.message : String(err) }
  } finally {
    clearTimeout(timer)
  }
}
