/**
 * Update check helpers (B18.2), shared by the main process and tests: semantic version
 * comparison and reading the latest GitHub release. Pure TS.
 */

/** Public releases of ForMax (installers are attached there by the release workflow). */
export const RELEASES_API = 'https://api.github.com/repos/jscode-es/formax/releases/latest'
export const RELEASES_PAGE = 'https://github.com/jscode-es/formax/releases'

export interface UpdateInfo {
  current: string
  latest: string | null
  available: boolean
  /** Release page to download from (always under RELEASES_PAGE). */
  url: string
  /** Release notes of the latest release (Markdown, as published on GitHub; trimmed). */
  notes?: string
  /** When the latest release was published (ISO 8601). */
  publishedAt?: string
  error?: string
}

/** Longest release notes kept (the dialog links to the page for the rest). */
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

/** UpdateInfo from the GitHub "latest release" JSON (drafts and pre-releases never count). */
export function readRelease(current: string, json: unknown): UpdateInfo {
  const r = json as { tag_name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown; body?: unknown; published_at?: unknown } | null
  const tag = typeof r?.tag_name === 'string' ? r.tag_name : null
  if (!tag || r?.draft === true || r?.prerelease === true) return { current, latest: null, available: false, url: RELEASES_PAGE }
  const page = typeof r?.html_url === 'string' && r.html_url.startsWith(`${RELEASES_PAGE}/`) ? r.html_url : RELEASES_PAGE
  const latest = tag.replace(/^v/, '')
  const info: UpdateInfo = { current, latest, available: compareVersions(latest, current) > 0, url: page }
  if (typeof r?.body === 'string' && r.body.trim()) {
    const body = r.body.replace(/\r\n/g, '\n').trim()
    info.notes = body.length > MAX_NOTES ? `${body.slice(0, MAX_NOTES).trimEnd()}…` : body
  }
  if (typeof r?.published_at === 'string' && !Number.isNaN(Date.parse(r.published_at))) info.publishedAt = r.published_at
  return info
}
