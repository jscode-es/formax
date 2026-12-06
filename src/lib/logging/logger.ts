/**
 * Renderer side of the activity log (Help › Activity log, ADR 0027). Entries are cleaned here
 * (shared/logging: redaction, length) and sent to the main process in small batches, which writes
 * the session file. Outside Electron (plain `next dev`) they are simply dropped.
 */
import { makeEntry, MAX_BATCH, type LogEntry, type LogLevel, type LogSource } from '@shared/logging/log-entry'
import { useNotificationStore } from '@/stores/notification-store'
import { useSettingsStore } from '@/stores/settings-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

type UiSource = Exclude<LogSource, 'app'>

let queue: LogEntry[] = []
let timer: ReturnType<typeof setTimeout> | null = null

function flush(): void {
  timer = null
  if (!queue.length) return
  const api = typeof window !== 'undefined' ? window.formax?.log : undefined
  while (queue.length) {
    const batch = queue.splice(0, MAX_BATCH)
    try {
      api?.write(batch)
    } catch {
      // The log must never break the app.
    }
  }
}

/** Adds an entry from the interface (commands, jobs, AI, agents, plugins…). */
export function log(level: LogLevel, source: UiSource, message: string, detail?: string): void {
  queue.push(makeEntry(level, source, message, detail))
  if (queue.length >= MAX_BATCH) flush()
  else if (!timer) timer = setTimeout(flush, 300)
}

/** Text of an error, for messages. */
export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

let installed = false

/**
 * Starts logging what the interface does by itself: uncaught errors, console warnings and errors,
 * the toasts shown to the user and workspace changes. Called once at startup.
 */
export function installUiLogging(): void {
  if (installed || typeof window === 'undefined') return
  installed = true

  window.addEventListener('error', (e) => log('error', 'ui', `Uncaught error: ${e.message}`, e.error instanceof Error ? e.error.stack : `${e.filename}:${e.lineno}`))
  window.addEventListener('unhandledrejection', (e) => log('error', 'ui', `Unhandled rejection: ${errorText(e.reason)}`, e.reason instanceof Error ? e.reason.stack : undefined))

  for (const [name, level] of [['warn', 'warn'], ['error', 'error']] as const) {
    const original = console[name].bind(console)
    console[name] = (...args: unknown[]) => {
      original(...args)
      try {
        const err = args.find((a): a is Error => a instanceof Error)
        const text = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : safeJson(a))).join(' ')
        log(level, 'ui', text.split('\n')[0] ?? '', err?.stack)
      } catch {
        // Never let logging break a console call.
      }
    }
  }

  // What the user was told (toasts), as it was told.
  useNotificationStore.subscribe((s, prev) => {
    const latest = s.items[0]
    // By id: marking notices as read replaces the objects but adds nothing new.
    if (!latest || latest.id === prev.items[0]?.id) return
    const level: LogLevel = latest.level === 'error' ? 'error' : latest.level === 'warning' ? 'warn' : 'info'
    log(level, 'ui', `Notice: ${latest.message}`, latest.description)
  })

  useWorkspaceStore.subscribe((s, prev) => {
    if (s.active !== prev.active) log('info', 'ui', `Workspace: ${s.active}`)
  })

  // The main process applies the limits chosen in Settings › Data.
  const configure = () => {
    const v = useSettingsStore.getState().values
    window.formax?.log?.configure({ keepSessions: v.logKeepSessions, maxSessionMb: v.logMaxSessionMb })
  }
  configure()
  useSettingsStore.subscribe((s, prev) => {
    if (s.values.logKeepSessions !== prev.values.logKeepSessions || s.values.logMaxSessionMb !== prev.values.logMaxSessionMb) configure()
  })
  window.addEventListener('beforeunload', flush)
  log('info', 'ui', 'Interface ready')
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value)?.slice(0, 500) ?? String(value)
  } catch {
    return String(value)
  }
}
