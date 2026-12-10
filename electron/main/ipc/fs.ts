import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { RecentProject } from '../../../shared/types/formax-api'

/**
 * File system bridge. The renderer can only touch:
 *  - files the user chose in an open/save dialog during this session,
 *  - recent projects (chosen by the user in earlier sessions),
 *  - the app data folder (userData).
 */
const granted = new Set<string>()
/** Folders the user chose in a folder dialog: files inside them may be read and written. */
const grantedDirs = new Set<string>()
const normalize = (p: string) => path.resolve(p)
const grant = (p: string) => granted.add(normalize(p))
const isInside = (child: string, parent: string) => {
  const rel = path.relative(parent, child)
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function assertAllowed(p: string): string {
  const abs = normalize(p)
  if (granted.has(abs) || isInside(abs, app.getPath('userData')) || [...grantedDirs].some((dir) => isInside(abs, dir))) return abs
  throw new Error('Access denied: path was not chosen by the user')
}

const MAX_RECENT = 12
const recentFile = () => path.join(app.getPath('userData'), 'recent.json')

async function readRecent(): Promise<RecentProject[]> {
  try {
    const data = JSON.parse(await fsp.readFile(recentFile(), 'utf8')) as RecentProject[]
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

async function writeRecent(list: RecentProject[]): Promise<void> {
  await fsp.mkdir(path.dirname(recentFile()), { recursive: true })
  await fsp.writeFile(recentFile(), JSON.stringify(list, null, 2), 'utf8')
}

const filtersSchema = z.array(z.object({ name: z.string().max(100), extensions: z.array(z.string().max(20)).max(30) })).max(20).optional()
const openSchema = z.object({ title: z.string().max(200).optional(), filters: filtersSchema, multiple: z.boolean().optional(), directory: z.boolean().optional() })
const saveSchema = z.object({
  title: z.string().max(200).optional(),
  defaultPath: z.string().max(1000).optional(),
  filters: filtersSchema,
  companions: z.array(z.string().regex(/^[a-z0-9]{1,8}$/i)).max(4).optional(),
})
const pathSchema = z.string().min(1).max(4096)
const dataSchema = z.instanceof(Uint8Array)

const windowOf = (e: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender) ?? undefined

export function registerFsHandlers(): void {
  ipcMain.handle(IpcChannels.fsOpenDialog, async (e, raw: unknown) => {
    const opts = openSchema.parse(raw)
    const win = windowOf(e)
    type Property = 'openFile' | 'openDirectory' | 'createDirectory' | 'multiSelections'
    const properties: Property[] = opts.directory ? ['openDirectory', 'createDirectory'] : opts.multiple ? ['openFile', 'multiSelections'] : ['openFile']
    const dialogOptions = { title: opts.title, ...(opts.directory ? {} : { filters: opts.filters }), properties }
    const result = win ? await dialog.showOpenDialog(win, dialogOptions) : await dialog.showOpenDialog(dialogOptions)
    if (result.canceled) return []
    if (opts.directory) result.filePaths.forEach((dir) => grantedDirs.add(normalize(dir)))
    else result.filePaths.forEach(grant)
    return result.filePaths
  })

  ipcMain.handle(IpcChannels.fsSaveDialog, async (e, raw: unknown) => {
    const { companions, ...opts } = saveSchema.parse(raw)
    const win = windowOf(e)
    const result = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (result.canceled || !result.filePath) return null
    grant(result.filePath)
    // Files written next to the chosen one with the same name (e.g. a sprite sheet's .json).
    const parsed = path.parse(result.filePath)
    for (const ext of companions ?? []) grant(path.join(parsed.dir, `${parsed.name}.${ext}`))
    return result.filePath
  })

  ipcMain.handle(IpcChannels.fsReadFile, async (_e, rawPath: unknown) => {
    const file = assertAllowed(pathSchema.parse(rawPath))
    return new Uint8Array(await fsp.readFile(file))
  })

  // Same rules, but a missing file is a normal answer (null), not an error in the log (first run).
  ipcMain.handle(IpcChannels.fsReadFileOptional, async (_e, rawPath: unknown) => {
    const file = assertAllowed(pathSchema.parse(rawPath))
    try {
      return new Uint8Array(await fsp.readFile(file))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  })

  ipcMain.handle(IpcChannels.fsWriteFile, async (_e, rawPath: unknown, rawData: unknown) => {
    const file = assertAllowed(pathSchema.parse(rawPath))
    const data = dataSchema.parse(rawData)
    await fsp.mkdir(path.dirname(file), { recursive: true })
    // Write to a temp file and rename, so a crash never leaves a half-written project.
    const tmp = `${file}.tmp-${process.pid}`
    await fsp.writeFile(tmp, data)
    await fsp.rename(tmp, file)
  })

  ipcMain.handle(IpcChannels.fsDelete, async (_e, rawPath: unknown) => {
    const file = normalize(pathSchema.parse(rawPath))
    // Deleting is only allowed inside the app data folder, never on user-chosen paths.
    if (!isInside(file, app.getPath('userData'))) throw new Error('Access denied: can only delete app data')
    // Folders only inside userData/projects (a project's own data, e.g. its library: ADR 0037).
    const stat = await fsp.stat(file).catch(() => null)
    if (stat?.isDirectory()) {
      if (!isInside(file, path.join(app.getPath('userData'), 'projects'))) throw new Error('Access denied: can only delete project data folders')
      await fsp.rm(file, { recursive: true, force: true })
      return
    }
    await fsp.rm(file, { force: true })
  })

  // Folder names only, and only inside the app data folder (e.g. userData/projects, ADR 0037).
  ipcMain.handle(IpcChannels.fsListDir, async (_e, rawPath: unknown) => {
    const dir = normalize(pathSchema.parse(rawPath))
    if (!isInside(dir, app.getPath('userData'))) throw new Error('Access denied: can only list app data')
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])
    return entries.filter((e) => e.isDirectory()).map((e) => e.name)
  })

  ipcMain.handle(IpcChannels.appGetPaths, () => ({ userData: app.getPath('userData') }))

  ipcMain.handle(IpcChannels.recentList, async () => {
    const list = await readRecent()
    const existing: RecentProject[] = []
    for (const item of list) {
      try {
        await fsp.access(item.path)
        grant(item.path) // the user opened it before
        existing.push(item)
      } catch {
        // file moved or deleted: drop it
      }
    }
    if (existing.length !== list.length) await writeRecent(existing)
    return existing
  })

  ipcMain.handle(IpcChannels.recentAdd, async (_e, rawPath: unknown) => {
    const file = assertAllowed(pathSchema.parse(rawPath))
    const entry: RecentProject = { path: file, name: path.basename(file, path.extname(file)), openedAt: new Date().toISOString() }
    const list = (await readRecent()).filter((r) => normalize(r.path) !== file)
    await writeRecent([entry, ...list].slice(0, MAX_RECENT))
    app.addRecentDocument(file)
  })

  ipcMain.handle(IpcChannels.recentClear, async () => {
    await writeRecent([])
    app.clearRecentDocuments()
  })
}
