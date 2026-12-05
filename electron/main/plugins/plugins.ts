import { app, ipcMain, shell } from 'electron'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import { pluginManifestSchema, type PluginScan } from '../../../shared/types/plugin'
import { checkPluginSignature, parseSignatureFile, parseTrustedKeys, type TrustedKeys } from './signature'
import { fetchCatalog, installFromCatalog, uninstallPlugin } from './catalog'

/** Largest plugin script read (a plugin is a small script, not a bundle of assets). */
const MAX_SCRIPT_BYTES = 2 * 1024 * 1024
const pluginIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{1,63}$/)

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

/** Publisher keys the user trusts (userData/plugins/trusted-keys.json); none if missing or bad. */
export async function trustedKeys(): Promise<TrustedKeys> {
  try {
    return parseTrustedKeys(await fsp.readFile(path.join(pluginRoots()[1]!.dir, 'trusted-keys.json'), 'utf8'))
  } catch {
    return {}
  }
}

/**
 * Reads every plugin folder: manifest validated, script read (never executed here), signature
 * checked (ADR 0018). A plugin whose signature does not match is refused.
 */
export async function scanPlugins(): Promise<PluginScan> {
  const out: PluginScan = { plugins: [], errors: [] }
  const ids = new Set<string>()
  const trusted = await trustedKeys()
  for (const root of pluginRoots()) {
    let entries: string[] = []
    try {
      // Dot folders are the catalog's staging area (catalog.ts), not plugins.
      entries = (await fsp.readdir(root.dir, { withFileTypes: true })).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name)
    } catch {
      continue // no folder yet
    }
    for (const name of entries) {
      const dir = path.join(root.dir, name)
      try {
        const manifestText = await fsp.readFile(path.join(dir, 'plugin.json'), 'utf8')
        const manifest = pluginManifestSchema.parse(JSON.parse(manifestText))
        if (ids.has(manifest.id)) throw new Error(`duplicate id "${manifest.id}"`)
        const main = path.resolve(dir, manifest.main)
        if (!inside(main, dir)) throw new Error('main is outside the plugin folder')
        const stat = await fsp.stat(main)
        if (stat.size > MAX_SCRIPT_BYTES) throw new Error('script too large')
        const code = await fsp.readFile(main, 'utf8')
        let trust: PluginScan['plugins'][number]['trust'] = 'builtin'
        let keyId: string | undefined
        if (root.source === 'user') {
          const sigText = await fsp.readFile(path.join(dir, 'plugin.sig'), 'utf8').catch(() => null)
          const check = checkPluginSignature({
            id: manifest.id,
            version: manifest.version,
            manifestBytes: manifestText,
            scriptBytes: code,
            signature: sigText === null ? null : parseSignatureFile(sigText),
            trusted,
          })
          trust = check.trust
          keyId = check.keyId
        }
        out.plugins.push({ manifest, source: root.source, code, trust, ...(keyId ? { keyId } : {}) })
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
  ipcMain.handle(IpcChannels.pluginsCatalog, () => fetchCatalog())
  ipcMain.handle(IpcChannels.pluginsInstall, (_e, id: unknown) => installFromCatalog(pluginIdSchema.parse(id)))
  ipcMain.handle(IpcChannels.pluginsUninstall, (_e, id: unknown) => uninstallPlugin(pluginIdSchema.parse(id)))
  ipcMain.handle(IpcChannels.pluginsOpenFolder, async () => {
    const dir = pluginRoots()[1]!.dir
    await fsp.mkdir(dir, { recursive: true })
    await shell.openPath(dir)
  })
}
