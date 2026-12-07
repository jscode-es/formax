/**
 * Update check helpers (B18.2), shared by the main process and tests: semantic version
 * comparison and reading `app/latest.json` from the ForMax CDN. Pure TS.
 */
import { DOWNLOAD_PAGE, isCdnUrl, SHA256, type CdnPlatform } from '../cdn/config'

/** Installer of one platform, as published in `latest.json`. */
export interface UpdateDownload {
  url: string
  size: number
  sha256: string
}

export interface UpdateInfo {
  current: string
  latest: string | null
  available: boolean
  /** The installed version is older than the minimum supported one: updating is not optional. */
  mandatory?: boolean
  /** Page to get ForMax by hand (used when there is no installer for this platform). */
  url: string
  /** Installer for this platform, verified with its SHA-256 after downloading. */
  download?: UpdateDownload
  /** Release notes (Markdown; trimmed). */
  notes?: string
  /** When the latest version was published (ISO 8601). */
  publishedAt?: string
  error?: string
}

/** Longest release notes kept. */
export const MAX_NOTES = 8000

/** Numeric parts and pre-release tag of "v1.2.3-beta.1". */
function parse(v: string): { nums: number[]; pre: string | null } | null {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(v.trim())
  if (!m) return null
  return { nums: [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)], pre: m[4] ?? null }
}

/** >0 when a is newer than b, <0 when older, 0 when equal or not comparable. */
export function compareVersions(a: string, b: string): number {
  const pa = parse(a), pb = parse(b)
  if (!pa || !pb) return 0
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return pa.nums[i]! - pb.nums[i]!
  // A release is newer than its pre-releases (1.0.0 > 1.0.0-beta).
  if (pa.pre === pb.pre) return 0
  if (!pa.pre) return 1
  if (!pb.pre) return -1
  return pa.pre < pb.pre ? -1 : 1
}

/** A version this file can compare ("1.2.3", "v1.2", "1.0.0-beta.1"). */
export const isVersion = (v: unknown): v is string => typeof v === 'string' && parse(v) !== null

function readDownload(raw: unknown): UpdateDownload | undefined {
  const d = raw as { url?: unknown; size?: unknown; sha256?: unknown } | null
  if (!d || !isCdnUrl(d.url) || typeof d.sha256 !== 'string' || !SHA256.test(d.sha256)) return undefined
  if (typeof d.size !== 'number' || !Number.isSafeInteger(d.size) || d.size <= 0) return undefined
  return { url: d.url, size: d.size, sha256: d.sha256.toLowerCase() }
}

/**
 * UpdateInfo from the CDN's `latest.json`:
 * { version, minSupportedVersion?, notes?, publishedAt?, platforms: { "windows-x64": { url, size, sha256 }, … } }.
 * Anything malformed is ignored rather than trusted (no version = "no update").
 */
export function readLatest(current: string, json: unknown, platform: CdnPlatform | null): UpdateInfo {
  const r = json as { version?: unknown; minSupportedVersion?: unknown; notes?: unknown; publishedAt?: unknown; platforms?: unknown } | null
  if (!r || !isVersion(r.version)) return { current, latest: null, available: false, url: DOWNLOAD_PAGE }
  const latest = r.version.trim().replace(/^v/, '')
  const available = compareVersions(latest, current) > 0
  const info: UpdateInfo = { current, latest, available, url: DOWNLOAD_PAGE }
  // Mandatory only makes sense when there is something newer to move to.
  if (available && isVersion(r.minSupportedVersion) && compareVersions(current, r.minSupportedVersion) < 0) info.mandatory = true
  const platforms = r.platforms as Record<string, unknown> | null | undefined
  const download = platform && platforms && typeof platforms === 'object' ? readDownload(platforms[platform]) : undefined
  if (available && download) info.download = download
  if (typeof r.notes === 'string' && r.notes.trim()) {
    const body = r.notes.replace(/\r\n/g, '\n').trim()
    info.notes = body.length > MAX_NOTES ? `${body.slice(0, MAX_NOTES).trimEnd()}…` : body
  }
  if (typeof r.publishedAt === 'string' && !Number.isNaN(Date.parse(r.publishedAt))) info.publishedAt = r.publishedAt
  return info
}
