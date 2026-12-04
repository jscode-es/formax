import { app, ipcMain, shell } from 'electron'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { IpcChannels } from '../../../shared/ipc/channels'
import { pluginManifestSchema, type PluginScan } from '../../../shared/types/plugin'

/** Largest plugin script read (a plugin is a small script, not a bundle of assets). */
const MAX_SCRIPT_BYTES = 2 * 1024 * 1024

/** Plugins shipped with the app (resources/plugins) and the user's (userData/plugins). */
export function pluginRoots(): { dir: string; source: 'builtin' | 'user' }[] {
  const builtin = app.isPackaged ? path.join(process.resourcesPath, 'resources', 'plugins') : path.join(app.getAppPath(), 'resources', 'plugins')
  return [
    { dir: builtin, source: 'builtin' },
    { dir: path.join(app.getPath('userData'), 'plugins'), source: 'user' },
  ]
}

const inside = (child: string, parent: string) => {
  const rel = path.relative(parent, child)
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** Reads every plugin folder: manifest validated, script read (never executed here). */
export async function scanPlugins(): Promise<PluginScan> {
  const out: PluginScan = { plugins: [], errors: [] }
  const ids = new Set<string>()
  for (const root of pluginRoots()) {
    let entries: string[] = []
    try {
      entries = (await fsp.readdir(root.dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
    } catch {
      continue // no folder yet
    }
    for (const name of entries) {
      const dir = path.join(root.dir, name)
      try {
        const manifest = pluginManifestSchema.parse(JSON.parse(await fsp.readFile(path.join(dir, 'plugin.json'), 'utf8')))
        if (ids.has(manifest.id)) throw new Error(`duplicate id "${manifest.id}"`)
        const main = path.resolve(dir, manifest.main)
        if (!inside(main, dir)) throw new Error('main is outside the plugin folder')
        const stat = await fsp.stat(main)
        if (stat.size > MAX_SCRIPT_BYTES) throw new Error('script too large')
        out.plugins.push({ manifest, source: root.source, code: await fsp.readFile(main, 'utf8') })
        ids.add(manifest.id)
      } catch (err) {
        out.errors.push({ folder: `${root.source}/${name}`, error: err instanceof Error ? err.message : String(err) })
      }
    }
  }
  return out
}

export function registerPluginHandlers(): void {
  ipcMain.handle(IpcChannels.pluginsList, () => scanPlugins())
  ipcMain.handle(IpcChannels.pluginsOpenFolder, async () => {
    const dir = pluginRoots()[1]!.dir
    await fsp.mkdir(dir, { recursive: true })
    await shell.openPath(dir)
  })
}
