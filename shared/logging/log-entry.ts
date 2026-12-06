/**
 * Activity log (Help › Activity log): one entry per line (JSON Lines), one file per session.
 * Shared by the main process, which writes the files, and the renderer, which sends its own
 * entries and shows them. Pure TS: formatting, redaction of secrets and session housekeeping.
 */

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

/** Where an entry comes from. */
export const LOG_SOURCES = ['app', 'ui', 'command', 'job', 'ai', 'agent', 'plugin'] as const
export type LogSource = (typeof LOG_SOURCES)[number]

export interface LogEntry {
  /** Milliseconds since the epoch. */
  t: number
  level: LogLevel
  source: LogSource
  message: string
  /** Extra detail (stack trace, ids…), shown when the entry is expanded. */
  detail?: string
}

export const MAX_MESSAGE = 2000
export const MAX_DETAIL = 8000
/** Most entries the renderer sends in one batch. */
export const MAX_BATCH = 200
/** Entries kept in memory for the current session and shown at most in the dialog. */
export const LOG_VIEW_LIMIT = 5000

/** Limits chosen in Settings › Data (and their bounds). */
export const LOG_LIMITS = { keepSessions: { min: 1, max: 50, default: 10 }, maxSessionMb: { min: 1, max: 100, default: 5 } } as const

const SECRET_PATTERNS: [RegExp, string][] = [
  // Authorization headers and bearer tokens.
  [/\b(authorization\s*[:=]\s*)(?:bearer\s+|basic\s+)?[^\s"',;]+/gi, '$1***'],
  [/\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer ***'],
  // Well-known key formats: OpenAI/Anthropic style, GitHub, Tripo, Meshy, Hugging Face, Slack, AWS.
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, '***'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, '***'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, '***'],
  [/\btsk_[A-Za-z0-9_-]{12,}/g, '***'],
  [/\bmsy_[A-Za-z0-9_-]{12,}/g, '***'],
  [/\bhf_[A-Za-z0-9]{20,}/g, '***'],
  [/\bxox[abpors]-[A-Za-z0-9-]{10,}/g, '***'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '***'],
  // key=value / "key": "value" for names that hold secrets.
  [/(["']?\b(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|client[_-]?secret)\b["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, '$1***'],
]

/** Text with API keys, tokens, passwords and authorization headers replaced by ***. */
export function redact(text: string): string {
  let out = text
  for (const [re, by] of SECRET_PATTERNS) out = out.replace(re, by)
  return out
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

/** A clean entry: valid level and source, redacted and length-limited text. */
export function makeEntry(level: LogLevel, source: LogSource, message: string, detail?: string, t = Date.now()): LogEntry {
  const entry: LogEntry = { t, level, source, message: clip(redact(String(message)), MAX_MESSAGE) }
  if (detail) entry.detail = clip(redact(String(detail)), MAX_DETAIL)
  return entry
}

/** An entry from untrusted input (another process, a file), or null when it is not one. */
export function toEntry(raw: unknown): LogEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.t !== 'number' || !Number.isFinite(r.t)) return null
  if (!LOG_LEVELS.includes(r.level as LogLevel) || !LOG_SOURCES.includes(r.source as LogSource)) return null
  if (typeof r.message !== 'string') return null
  return makeEntry(r.level as LogLevel, r.source as LogSource, r.message, typeof r.detail === 'string' ? r.detail : undefined, r.t)
}

/** One JSON Lines line → entry (null for a broken or foreign line). */
export function parseLogLine(line: string): LogEntry | null {
  const s = line.trim()
  if (!s) return null
  try {
    return toEntry(JSON.parse(s))
  } catch {
    return null
  }
}

/** Plain-text form for copying: "12:03:41.250  WARN  ai  message". */
export function formatEntry(e: LogEntry): string {
  const d = new Date(e.t)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
  const head = `${time}  ${e.level.toUpperCase().padEnd(5)}  ${e.source.padEnd(7)}  ${e.message}`
  return e.detail ? `${head}\n${e.detail.replace(/^/gm, '    ')}` : head
}

/** Session file name: sortable by start time ("session-20261206-014812-4321.jsonl"). */
export function sessionFileName(start: Date, pid: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}-${pad(start.getHours())}${pad(start.getMinutes())}${pad(start.getSeconds())}`
  return `session-${stamp}-${pid}.jsonl`
}

export const SESSION_FILE = /^session-\d{8}-\d{6}-\d+\.jsonl$/

/** Start time written in a session file name (local time), or null. */
export function sessionStart(name: string): number | null {
  const m = /^session-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-\d+\.jsonl$/.exec(name)
  if (!m) return null
  return new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime()
}

/** Session files to delete so that only the newest `keep` remain (never `current`). */
export function sessionsToPrune(names: readonly string[], keep: number, current: string): string[] {
  const sessions = names.filter((n) => SESSION_FILE.test(n)).sort()
  const others = sessions.filter((n) => n !== current)
  const room = Math.max(0, keep - (sessions.includes(current) ? 1 : 0))
  return others.slice(0, Math.max(0, others.length - room))
}

/** What the writer does with an entry once the session file has `bytes` written (cap in bytes). */
export function admitEntry(level: LogLevel, bytes: number, cap: number): 'write' | 'skip' | 'stop' {
  if (bytes < cap) return 'write'
  // Over the cap only warnings and errors are kept, up to half as much again; then nothing.
  if (bytes >= cap * 1.5) return 'stop'
  return level === 'warn' || level === 'error' ? 'write' : 'skip'
}

/** Clamp a setting to its bounds (bad values fall back to the default). */
export function clampLimit(key: keyof typeof LOG_LIMITS, value: unknown): number {
  const { min, max, default: def } = LOG_LIMITS[key]
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : def
  return Math.min(max, Math.max(min, n))
}
