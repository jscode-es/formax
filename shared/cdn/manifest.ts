/**
 * Model manifest of the CDN (`models/manifest.json`) and the local registry of what is installed.
 * Pure TS, shared by the main process and tests: reading untrusted JSON and deciding what to
 * download, keep and delete. No file or network access here.
 */
import { compareVersions } from '../update/version'
import { isCdnUrl, SHA256 } from './config'

export interface ManifestFile {
  /** Where the file goes, relative to the weights folder (forward slashes). */
  path: string
  url: string
  size: number
  sha256: string
}

export interface ManifestModel {
  id: string
  name: string
  version: string
  /** The app downloads it on its own at startup; the feature that needs it stays blocked until then. */
  required: boolean
  minAppVersion?: string
  /**
   * 'origin': the weights are not hosted on the CDN (the owner's choice: e.g. ForMax Image Max,
   * ~160 GB) and the app downloads them from where they are published. No token: only public
   * repositories may be marked so (ADR 0047). Absent: every file comes from the CDN.
   */
  source?: 'origin'
  files: ManifestFile[]
}

export interface ModelsManifest {
  schema: 1
  models: ManifestModel[]
}

/** What the app has verified on disk for one model. */
export interface InstalledModel {
  version: string
  /** path → hash and size of the verified file. */
  files: Record<string, { sha256: string; size: number }>
}

export interface ModelRegistry {
  schema: 1
  models: Record<string, InstalledModel>
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A relative path that stays inside its folder: no drive, no "..", no empty or odd segments. */
export function isSafeRelativePath(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.length > 400 || p.includes('\\') || p.includes('\0') || p.startsWith('/') || /^[A-Za-z]:/.test(p)) return false
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && !/[<>:"|?*]/.test(seg) && !/[ .]$/.test(seg))
}

function readFile(raw: unknown): ManifestFile | null {
  if (!isRecord(raw)) return null
  const { path, url, size, sha256 } = raw
  if (!isSafeRelativePath(path) || path.endsWith('.part') || !isCdnUrl(url)) return null
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return null
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) return null
  return { path, url, size, sha256: sha256.toLowerCase() }
}

function readModel(raw: unknown): ManifestModel | null {
  if (!isRecord(raw)) return null
  const { id, name, version, required, minAppVersion, source, files } = raw
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) return null
  // No files is valid: a model the CDN only announces (e.g. marks as required) and whose weights
  // come from elsewhere because their license does not let us host them.
  if (typeof version !== 'string' || !version.trim() || !Array.isArray(files)) return null
  const read = files.map(readFile)
  // One bad file makes the whole model unusable: a partial model must never look complete.
  if (read.some((f) => !f)) return null
  const list = read as ManifestFile[]
  if (new Set(list.map((f) => f.path.toLowerCase())).size !== list.length) return null
  return {
    id,
    name: typeof name === 'string' && name.trim() ? name.trim() : id,
    version: version.trim(),
    required: required === true,
    ...(typeof minAppVersion === 'string' && minAppVersion.trim() ? { minAppVersion: minAppVersion.trim() } : {}),
    // A model from its origin has no files of ours: listing some would make it half-hosted.
    ...(source === 'origin' && !list.length ? { source: 'origin' as const } : {}),
    files: list,
  }
}

/** The manifest, without the models that are malformed. null: not a manifest this app understands. */
export function readManifest(json: unknown): ModelsManifest | null {
  if (!isRecord(json) || json.schema !== 1 || !Array.isArray(json.models)) return null
  const models: ManifestModel[] = []
  const seen = new Set<string>()
  for (const raw of json.models) {
    const m = readModel(raw)
    if (!m || seen.has(m.id)) continue
    seen.add(m.id)
    models.push(m)
  }
  return { schema: 1, models }
}

/** The local registry; anything unreadable counts as "nothing installed". */
export function readRegistry(json: unknown): ModelRegistry {
  const out: ModelRegistry = { schema: 1, models: {} }
  if (!isRecord(json) || !isRecord(json.models)) return out
  for (const [id, raw] of Object.entries(json.models)) {
    if (!isRecord(raw) || typeof raw.version !== 'string' || !isRecord(raw.files)) continue
    const files: InstalledModel['files'] = {}
    for (const [p, f] of Object.entries(raw.files)) {
      if (isSafeRelativePath(p) && isRecord(f) && typeof f.sha256 === 'string' && SHA256.test(f.sha256) && typeof f.size === 'number') files[p] = { sha256: f.sha256.toLowerCase(), size: f.size }
    }
    out.models[id] = { version: raw.version, files }
  }
  return out
}

/** Can this app version use the model? (no minAppVersion = any version). */
export function isModelCompatible(model: ManifestModel, appVersion: string): boolean {
  return !model.minAppVersion || compareVersions(appVersion, model.minAppVersion) >= 0
}

export interface ModelPlan {
  /**
   * current = nothing to do · missing = never installed · outdated = some file changed or was
   * removed upstream · incompatible = needs a newer app (nothing is downloaded).
   */
  state: 'current' | 'missing' | 'outdated' | 'incompatible'
  /** Files to download (new or with a different hash). */
  download: ManifestFile[]
  /** Installed files the new version no longer has: deleted once the new ones are verified. */
  remove: string[]
  /** Bytes to download. */
  bytes: number
}

/** What has to happen for `model` given what is installed. */
export function planModel(model: ManifestModel, installed: InstalledModel | undefined, appVersion: string): ModelPlan {
  if (!isModelCompatible(model, appVersion)) return { state: 'incompatible', download: [], remove: [], bytes: 0 }
  const have = installed?.files ?? {}
  const download = model.files.filter((f) => have[f.path]?.sha256 !== f.sha256)
  const wanted = new Set(model.files.map((f) => f.path))
  const remove = Object.keys(have).filter((p) => !wanted.has(p))
  const bytes = download.reduce((sum, f) => sum + f.size, 0)
  const changed = download.length > 0 || remove.length > 0 || installed?.version !== model.version
  return { state: !installed ? 'missing' : changed ? 'outdated' : 'current', download, remove, bytes }
}

/** The registry entry once every file of `model` is verified on disk. */
export function installedFrom(model: ManifestModel): InstalledModel {
  return { version: model.version, files: Object.fromEntries(model.files.map((f) => [f.path, { sha256: f.sha256, size: f.size }])) }
}

/** Does the manifest serve the files of this folder (e.g. a Hugging Face repo "owner/name")? */
export function coversFolder(model: ManifestModel, folder: string): boolean {
  const prefix = `${folder.replace(/\/+$/, '')}/`
  return model.files.some((f) => f.path.startsWith(prefix))
}

/**
 * Weight folders of a recipe that the CDN does not serve: all of them when the model is not in the
 * manifest. The app installs models only from the CDN (ADR 0047), so any folder here means the
 * model cannot be installed yet.
 */
export function missingFolders(model: ManifestModel | null, folders: readonly string[]): string[] {
  // Weights from their origin: nothing is missing on the CDN, the installer fetches them there.
  if (model?.source === 'origin') return []
  return folders.filter((folder) => !model || !coversFolder(model, folder))
}
