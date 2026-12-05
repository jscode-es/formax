import { net } from 'electron'
import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { pluginManifestSchema } from '../../../shared/types/plugin'
import {
  CATALOG_URL,
  MAX_CATALOG_BYTES,
  MAX_PLUGIN_FILE_BYTES,
  allowedFileUrl,
  entryProblem,
  pluginCatalogSchema,
  type CatalogEntry,
  type CatalogResult,
} from '../../../shared/types/plugin-catalog'
import { pluginRoots, trustedKeys } from './plugins'
import { checkPluginSignature, parseSignatureFile } from './signature'

/**
 * Plugin catalog (ADR 0021). The renderer only ever names a plugin id: the main process reads
 * the catalog itself, downloads the files from allowed hosts, checks size and SHA-256 of each,
 * validates the manifest against the entry and the signature, and writes the folder last.
 * Offline, the catalog just reports an error: installed plugins keep working.
 */

const TIMEOUT_MS = 15_000

async function download(url: string, maxBytes: number): Promise<Uint8Array> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const declared = Number(res.headers.get('content-length') ?? 0)
  if (declared > maxBytes) throw new Error('file too large')
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.byteLength > maxBytes) throw new Error('file too large')
  return bytes
}

async function readCatalog(): Promise<CatalogEntry[]> {
  const bytes = await download(CATALOG_URL, MAX_CATALOG_BYTES)
  return pluginCatalogSchema.parse(JSON.parse(new TextDecoder().decode(bytes))).plugins
}

export async function fetchCatalog(): Promise<CatalogResult> {
  try {
    return { plugins: await readCatalog() }
  } catch (err) {
    return { plugins: [], error: err instanceof Error ? err.message : String(err) }
  }
}

const userRoot = () => pluginRoots()[1]!.dir
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Folder of the installed user plugin with this id (folder names need not match ids). */
async function userPluginFolder(id: string): Promise<string | null> {
  const root = userRoot()
  const dirs = await fsp.readdir(root, { withFileTypes: true }).catch(() => [])
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue
    try {
      const manifest = pluginManifestSchema.parse(JSON.parse(await fsp.readFile(path.join(root, d.name, 'plugin.json'), 'utf8')))
      if (manifest.id === id) return path.join(root, d.name)
    } catch {
      // not a plugin folder
    }
  }
  return null
}

/** Downloads, checks and installs (or updates) a catalog plugin. Throws with the reason. */
export async function installFromCatalog(id: string): Promise<void> {
  const entry = (await readCatalog()).find((p) => p.id === id)
  if (!entry) throw new Error(`"${id}" is not in the catalog`)
  const problem = entryProblem(entry)
  if (problem) throw new Error(problem)

  const files = new Map<string, Uint8Array>()
  for (const f of entry.files) {
    if (!allowedFileUrl(f.url)) throw new Error(`host not allowed: ${f.path}`)
    const bytes = await download(f.url, Math.min(f.size, MAX_PLUGIN_FILE_BYTES))
    if (bytes.byteLength !== f.size || sha256(bytes) !== f.sha256) throw new Error(`${f.path} does not match the catalog (hash)`)
    files.set(f.path, bytes)
  }

  const manifestText = new TextDecoder().decode(files.get('plugin.json')!)
  const manifest = pluginManifestSchema.parse(JSON.parse(manifestText))
  if (manifest.id !== entry.id || manifest.version !== entry.version) throw new Error('the manifest does not match the catalog entry')
  const asked = [...manifest.permissions].sort().join(',')
  if (asked !== [...entry.permissions].sort().join(',')) throw new Error('the manifest asks for other permissions than the catalog shows')
  const script = files.get(manifest.main)
  if (!script) throw new Error(`the catalog entry has no ${manifest.main}`)
  const sig = files.get('plugin.sig')
  // Throws when a signature is present but does not match the files (ADR 0018).
  checkPluginSignature({
    id: manifest.id,
    version: manifest.version,
    manifestBytes: manifestText,
    scriptBytes: script,
    signature: sig ? parseSignatureFile(new TextDecoder().decode(sig)) : null,
    trusted: await trustedKeys(),
  })

  // Write next to the plugins, then swap: a failed write never leaves a half plugin.
  const root = userRoot()
  await fsp.mkdir(root, { recursive: true })
  const staging = path.join(root, `.installing-${entry.id}`)
  await fsp.rm(staging, { recursive: true, force: true })
  for (const [rel, bytes] of files) {
    const target = path.join(staging, ...rel.split('/'))
    if (!target.startsWith(staging + path.sep)) throw new Error(`unsafe path ${rel}`)
    await fsp.mkdir(path.dirname(target), { recursive: true })
    await fsp.writeFile(target, bytes)
  }
  const previous = await userPluginFolder(entry.id)
  if (previous) await fsp.rm(previous, { recursive: true, force: true })
  await fsp.rename(staging, path.join(root, entry.id))
}

/** Removes an installed user plugin (never one shipped with the app). */
export async function uninstallPlugin(id: string): Promise<void> {
  const folder = await userPluginFolder(id)
  if (!folder) throw new Error(`"${id}" is not installed in the user plugins folder`)
  await fsp.rm(folder, { recursive: true, force: true })
}
