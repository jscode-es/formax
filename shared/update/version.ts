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
  error?: string
}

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
  const r = json as { tag_name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown } | null
  const tag = typeof r?.tag_name === 'string' ? r.tag_name : null
  if (!tag || r?.draft === true || r?.prerelease === true) return { current, latest: null, available: false, url: RELEASES_PAGE }
  const page = typeof r?.html_url === 'string' && r.html_url.startsWith(`${RELEASES_PAGE}/`) ? r.html_url : RELEASES_PAGE
  const latest = tag.replace(/^v/, '')
  return { current, latest, available: compareVersions(latest, current) > 0, url: page }
}
