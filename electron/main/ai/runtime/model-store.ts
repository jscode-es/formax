/**
 * Model files from the ForMax CDN (ADR 0030): reads `models/manifest.json`, keeps a local
 * registry of what is verified on disk (`userData/ai/registry.json`: id, version and hashes) and
 * downloads what is missing or outdated into the weights folder.
 *
 * The manifest only lists files; how a model is installed and run stays in its recipe
 * (`models.ts`). A file's `path` is relative to the weights folder and keeps the layout the
 * engines already expect ("owner/repo/…"), so a weight folder served by the CDN simply replaces
 * its Hugging Face download; folders the manifest does not serve still come from Hugging Face.
 *
 * Offline: the last manifest read is cached, and when there is none the app works with what is
 * installed. Nothing here shows errors on its own.
 */
import { app, net } from 'electron'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { cdnModelId } from '../../../../shared/ai/model-names'
import { CDN } from '../../../../shared/cdn/config'
import { installedFrom, planModel, readManifest, readRegistry, type ManifestModel, type ModelPlan, type ModelRegistry, type ModelsManifest } from '../../../../shared/cdn/manifest'
import { createSpeedMeter, etaSeconds, type TransferProgress } from '../../../../shared/cdn/transfer'
import { appLog } from '../../logging/app-log'
import { downloadVerified, ensureFreeSpace, verifyFile } from '../../services/download'

const aiRoot = () => path.join(app.getPath('userData'), 'ai')
const weightsRoot = () => path.join(aiRoot(), 'weights')
const registryFile = () => path.join(aiRoot(), 'registry.json')
const manifestCacheFile = () => path.join(aiRoot(), 'manifest-cache.json')
const fileOf = (relative: string) => path.join(weightsRoot(), ...relative.split('/'))

/** How long a manifest read from the network is reused without asking again. */
const MANIFEST_TTL_MS = 10 * 60 * 1000
let cached: { at: number; manifest: ModelsManifest } | null = null
let inFlight: Promise<ModelsManifest | null> | null = null
/** After a failed read the CDN is left alone for a while (offline: no waiting on every call). */
const RETRY_AFTER_MS = 60 * 1000
let failedAt = 0

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch {
    return null
  }
}

/** Writes through a temporary file so a crash never leaves half a JSON behind. */
async function writeJson(file: string, value: unknown): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(value, null, 1), 'utf8')
  await fsp.rm(file, { force: true })
  await fsp.rename(tmp, file)
}

async function fetchManifest(): Promise<ModelsManifest | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await net.fetch(CDN.modelsManifest, { signal: controller.signal, cache: 'no-store', headers: { 'User-Agent': `ForMax/${app.getVersion()}` } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json: unknown = await res.json()
    const manifest = readManifest(json)
    if (!manifest) throw new Error('unknown manifest schema')
    await writeJson(manifestCacheFile(), json).catch(() => {})
    return manifest
  } catch (err) {
    // No connection (or no manifest published yet) is a normal situation, not an error for the user.
    appLog('debug', 'ai', `model manifest not available: ${err instanceof Error ? err.message : String(err)}`)
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The model manifest. `network: false` never connects (status checks); otherwise the CDN is
 * asked at most every few minutes and the last good copy is used when it cannot be reached.
 */
export async function loadManifest(opts: { network?: boolean } = {}): Promise<ModelsManifest | null> {
  if (cached && (opts.network === false || Date.now() - cached.at < MANIFEST_TTL_MS)) return cached.manifest
  if (opts.network !== false && Date.now() - failedAt > RETRY_AFTER_MS) {
    inFlight ??= fetchManifest().finally(() => (inFlight = null))
    const fresh = await inFlight
    if (fresh) {
      cached = { at: Date.now(), manifest: fresh }
      return fresh
    }
    failedAt = Date.now()
  }
  if (cached) return cached.manifest
  const offline = readManifest(await readJson(manifestCacheFile()))
  // at: 0 → the next call that may use the network asks again.
  if (offline) cached = { at: 0, manifest: offline }
  return offline
}

export async function loadRegistry(): Promise<ModelRegistry> {
  return readRegistry(await readJson(registryFile()))
}

/**
 * The manifest entry of a model (by its internal id; the manifest and the registry use its CDN
 * id, see shared/ai/model-names.ts), or null when the CDN does not serve it or cannot be read.
 */
export async function manifestModel(id: string, opts: { network?: boolean } = {}): Promise<ManifestModel | null> {
  return (await loadManifest(opts))?.models.find((m) => m.id === cdnModelId(id)) ?? null
}

/** What is needed to bring a model's CDN files up to date (never connects when `network` is false). */
export async function planFor(id: string, opts: { network?: boolean } = {}): Promise<{ model: ManifestModel; plan: ModelPlan } | null> {
  const model = await manifestModel(id, opts)
  if (!model) return null
  return { model, plan: planModel(model, (await loadRegistry()).models[model.id], app.getVersion()) }
}

/** Forgets a model in the registry (its files were removed). */
export async function forgetModel(id: string): Promise<void> {
  const registry = await loadRegistry()
  const key = cdnModelId(id)
  if (!registry.models[key]) return
  delete registry.models[key]
  await writeJson(registryFile(), registry)
}

/** Deletes the partial downloads of a model (a cancelled install that will not be resumed). */
export async function discardPartials(model: ManifestModel): Promise<void> {
  for (const f of model.files) await fsp.rm(`${fileOf(f.path)}.part`, { force: true })
}

async function sizeOf(file: string): Promise<number> {
  try {
    return (await fsp.stat(file)).size
  } catch {
    return 0
  }
}

/** Removes the folders left empty after deleting old files (never above the weights folder). */
async function pruneEmptyFolders(file: string): Promise<void> {
  const root = weightsRoot()
  for (let dir = path.dirname(file); dir.startsWith(root + path.sep); dir = path.dirname(dir)) {
    try {
      await fsp.rmdir(dir)
    } catch {
      return
    }
  }
}

/**
 * Downloads and verifies the files of `model` that are missing or changed, then deletes the files
 * of the previous version and records the new one. Each file goes to `<file>.part` first and is
 * only moved into place with the right SHA-256, so an interrupted run can be resumed and a model
 * in use is never left half written. Throws on cancel (abort), no space, or a failed download.
 */
export async function syncModelFiles(model: ManifestModel, opts: { signal: AbortSignal; onProgress?: (p: TransferProgress) => void }): Promise<void> {
  const registry = await loadRegistry()
  const installed = registry.models[model.id]
  // The registry says what was verified; the disk says what is still there.
  if (installed) {
    for (const [p, f] of Object.entries(installed.files)) if ((await sizeOf(fileOf(p))) !== f.size) delete installed.files[p]
  }
  const plan = planModel(model, installed, app.getVersion())
  if (plan.state === 'incompatible') throw new Error(`MODEL_NEEDS_NEWER_APP: ${model.minAppVersion ?? ''}`)
  if (plan.state === 'current') return

  // Files already on disk with the right content (e.g. downloaded from Hugging Face before the
  // CDN existed) are adopted instead of downloaded again: hashing is far cheaper than GBs.
  const pending = []
  for (const f of plan.download) {
    opts.signal.throwIfAborted()
    const dest = fileOf(f.path)
    if ((await sizeOf(dest)) === f.size && (await verifyFile(dest, f, opts.signal))) continue
    pending.push(f)
  }

  const total = pending.reduce((sum, f) => sum + f.size, 0)
  let partial = 0
  for (const f of pending) partial += Math.min(f.size, await sizeOf(`${fileOf(f.path)}.part`))
  await ensureFreeSpace(weightsRoot(), total - partial)

  appLog('info', 'ai', `${model.id}: downloading ${pending.length} file(s) from the CDN (${total} bytes, version ${model.version})`)
  const meter = createSpeedMeter()
  let done = 0
  let session = 0
  for (const f of pending) {
    let fileReceived = 0
    let fileStart: number | null = null
    await downloadVerified({
      url: f.url,
      dest: fileOf(f.path),
      sha256: f.sha256,
      size: f.size,
      signal: opts.signal,
      fetch: net.fetch as typeof globalThis.fetch,
      onProgress: (p) => {
        // Bytes already on disk when this file (re)started do not count as speed.
        fileStart ??= p.received
        session += Math.max(0, p.received - Math.max(fileReceived, fileStart))
        fileReceived = p.received
        const speed = meter.sample(session)
        const received = done + p.received
        opts.onProgress?.({ file: f.path, received, total, bytesPerSecond: speed, etaSeconds: etaSeconds(total - received, speed) })
      },
    })
    done += f.size
  }

  // Only now that every new file is verified do the old ones go.
  for (const p of plan.remove) {
    await fsp.rm(fileOf(p), { force: true })
    await pruneEmptyFolders(fileOf(p))
  }
  const latest = await loadRegistry()
  latest.models[model.id] = installedFrom(model)
  await writeJson(registryFile(), latest)
  appLog('info', 'ai', `${model.id}: CDN files verified (version ${model.version})`)
}
