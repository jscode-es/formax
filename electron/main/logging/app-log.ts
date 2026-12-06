import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { format } from 'node:util'
import { IpcChannels } from '../../../shared/ipc/channels'
import {
  admitEntry, clampLimit, LOG_VIEW_LIMIT, makeEntry, MAX_BATCH, parseLogLine, SESSION_FILE, sessionFileName, sessionsToPrune, sessionStart, toEntry,
  type LogEntry, type LogLevel, type LogSource,
} from '../../../shared/logging/log-entry'
import type { LogSessionInfo } from '../../../shared/types/formax-api'

/**
 * Activity log (Help › Activity log, ADR 0027): every part of the app writes here (main process,
 * renderer, AI engines, agents, plugins). One JSON Lines file per session in userData/logs, the
 * newest sessions kept and each one capped in size (Settings › Data). Writes are synchronous
 * appends of small lines, so nothing is lost if the app crashes; the last entries also stay in
 * memory and go to open windows live (batched).
 */

const dir = () => path.join(app.getPath('userData'), 'logs')
const current = sessionFileName(new Date(), process.pid)
let keepSessions = 10
let capBytes = 5 * 1024 * 1024
let bytes = 0
let stopped = false
let ready = false
const recent: LogEntry[] = []
let outbox: LogEntry[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null

/** Limits saved by the renderer in settings.json (read once at start; the renderer updates them). */
function readSavedLimits(): void {
  try {
    const raw = JSON.parse(readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8')) as Record<string, unknown>
    keepSessions = clampLimit('keepSessions', raw.logKeepSessions)
    capBytes = clampLimit('maxSessionMb', raw.logMaxSessionMb) * 1024 * 1024
  } catch {
    // No settings yet: defaults.
  }
}

async function prune(): Promise<void> {
  try {
    const names = await fsp.readdir(dir())
    for (const name of sessionsToPrune(names, keepSessions, current)) await fsp.unlink(path.join(dir(), name)).catch(() => undefined)
  } catch {
    // Folder missing or unreadable: nothing to prune.
  }
}

function send(): void {
  flushTimer = null
  if (!outbox.length) return
  const batch = outbox
  outbox = []
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(IpcChannels.logEntries, batch)
}

function persist(entry: LogEntry): void {
  if (!ready || stopped) return
  const verdict = admitEntry(entry.level, bytes, capBytes)
  if (verdict === 'skip') return
  if (verdict === 'stop') {
    stopped = true
    const note = makeEntry('warn', 'app', `Activity log full for this session (${Math.round(capBytes / 1048576)} MB): nothing more is saved until the next start`)
    appendFileSync(path.join(dir(), current), `${JSON.stringify(note)}\n`)
    return
  }
  const line = `${JSON.stringify(entry)}\n`
  try {
    appendFileSync(path.join(dir(), current), line)
    bytes += Buffer.byteLength(line)
  } catch {
    // Disk full or folder gone: keep the app running, the memory copy still works.
  }
}

/** Adds an entry (already clean) from any part of the app. */
export function writeEntry(entry: LogEntry): void {
  recent.push(entry)
  if (recent.length > LOG_VIEW_LIMIT) recent.splice(0, recent.length - LOG_VIEW_LIMIT)
  persist(entry)
  outbox.push(entry)
  if (!flushTimer) flushTimer = setTimeout(send, 250)
}

/** Main-process shorthand. */
export function appLog(level: LogLevel, source: LogSource, message: string, detail?: string): void {
  writeEntry(makeEntry(level, source, message, detail))
}

/** console.* of the main process also goes to the log (it still prints as usual). */
function captureConsole(): void {
  const levels: [keyof Console, LogLevel][] = [['log', 'info'], ['info', 'info'], ['warn', 'warn'], ['error', 'error'], ['debug', 'debug']]
  for (const [name, level] of levels) {
    const original = console[name] as (...args: unknown[]) => void
    ;(console as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      original.apply(console, args)
      try {
        const err = args.find((a): a is Error => a instanceof Error)
        appLog(level, 'app', format(...args).split('\n')[0] ?? '', err?.stack)
      } catch {
        // Never let logging break a console call.
      }
    }
  }
  process.on('unhandledRejection', (reason) => appLog('error', 'app', `Unhandled rejection: ${String((reason as Error)?.message ?? reason)}`, (reason as Error)?.stack))
  // The monitor variant only observes: Electron's own handling of the crash is unchanged.
  process.on('uncaughtExceptionMonitor', (err) => appLog('error', 'app', `Uncaught exception: ${err.message}`, err.stack))
}

async function listSessions(): Promise<LogSessionInfo[]> {
  const names = await fsp.readdir(dir()).catch(() => [] as string[])
  const out: LogSessionInfo[] = []
  for (const name of names.filter((n) => SESSION_FILE.test(n)).sort().reverse()) {
    const stat = await fsp.stat(path.join(dir(), name)).catch(() => null)
    if (!stat) continue
    out.push({ name, startedAt: sessionStart(name) ?? stat.mtimeMs, bytes: stat.size, current: name === current })
  }
  return out
}

async function readSession(name: unknown): Promise<LogEntry[]> {
  if (name === current || name === undefined) return recent.slice()
  // Only session files of the log folder: never a path from the renderer.
  if (typeof name !== 'string' || !SESSION_FILE.test(name)) return []
  const text = await fsp.readFile(path.join(dir(), name), 'utf8').catch(() => '')
  const lines = text.split('\n')
  const out: LogEntry[] = []
  for (let i = lines.length - 1; i >= 0 && out.length < LOG_VIEW_LIMIT; i--) {
    const e = parseLogLine(lines[i]!)
    if (e) out.push(e)
  }
  return out.reverse()
}

/** Starts the log: folder, session file, old sessions removed, console captured, IPC. */
export function initAppLog(): void {
  try {
    mkdirSync(dir(), { recursive: true })
    readSavedLimits()
    ready = true
  } catch {
    // No log folder: entries stay in memory only.
  }
  captureConsole()
  void prune()
  appLog('info', 'app', `ForMax ${app.getVersion()} started (Electron ${process.versions.electron}, ${process.platform} ${process.arch})`)
  app.on('before-quit', () => appLog('info', 'app', 'ForMax closing'))

  ipcMain.on(IpcChannels.logWrite, (_e, raw: unknown) => {
    if (!Array.isArray(raw)) return
    for (const item of raw.slice(0, MAX_BATCH)) {
      const entry = toEntry(item)
      // The renderer may only write as itself, never as the main process.
      if (entry && entry.source !== 'app') writeEntry(entry)
    }
  })
  ipcMain.handle(IpcChannels.logSessions, () => listSessions())
  ipcMain.handle(IpcChannels.logRead, (_e, name: unknown) => readSession(name))
  ipcMain.handle(IpcChannels.logOpenFolder, async () => {
    await shell.openPath(dir())
  })
  ipcMain.handle(IpcChannels.logDeleteOld, async () => {
    const names = await fsp.readdir(dir()).catch(() => [] as string[])
    let removed = 0
    for (const name of names.filter((n) => SESSION_FILE.test(n) && n !== current)) {
      if (await fsp.unlink(path.join(dir(), name)).then(() => true, () => false)) removed++
    }
    appLog('info', 'app', `Deleted ${removed} old activity log session(s)`)
    return removed
  })
  ipcMain.on(IpcChannels.logConfigure, (_e, limits: unknown) => {
    const l = (limits ?? {}) as Record<string, unknown>
    keepSessions = clampLimit('keepSessions', l.keepSessions)
    capBytes = clampLimit('maxSessionMb', l.maxSessionMb) * 1024 * 1024
    if (stopped && bytes < capBytes * 1.5) stopped = false
    void prune()
  })
}
