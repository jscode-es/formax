/**
 * ForMax CDN (Cloudflare R2): the single place for its addresses. The app reads two small JSON
 * files that the release workflow rewrites; everything else they point to is immutable (each
 * version lives in its own folder), so downloads can always be resumed and verified.
 */
export const CDN_BASE = 'https://cdn.formax3d.app'

export const CDN = {
  /** Latest app version, minimum supported version, notes and one installer per platform. */
  appLatest: `${CDN_BASE}/app/latest.json`,
  /** AI model files served by the CDN (weights and pinned source code). */
  modelsManifest: `${CDN_BASE}/models/manifest.json`,
} as const

/** Where a person downloads ForMax by hand (shown when there is no installer for their platform). */
export const DOWNLOAD_PAGE = 'https://formax3d.app'

/** Platform keys of `latest.json`. */
export type CdnPlatform = 'windows-x64' | 'windows-arm64' | 'macos-arm64' | 'macos-x64' | 'linux-x64' | 'linux-arm64'

/** `process.platform` + `process.arch` → key of `latest.json` (null: no installer is published for it). */
export function cdnPlatform(platform: string, arch: string): CdnPlatform | null {
  const os = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'macos' : platform === 'linux' ? 'linux' : null
  if (!os || (arch !== 'x64' && arch !== 'arm64')) return null
  return `${os}-${arch}` as CdnPlatform
}

/** Only https addresses on the CDN host are ever downloaded (a tampered JSON cannot point elsewhere). */
export function isCdnUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.host === new URL(CDN_BASE).host && !u.username && !u.password
  } catch {
    return false
  }
}

export const SHA256 = /^[0-9a-f]{64}$/i
