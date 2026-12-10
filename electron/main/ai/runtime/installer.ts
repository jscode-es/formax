import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, promises as fsp } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ManagedModelId, ModelInstallProgress, ModelStatus, RequiredModelInfo } from '../../../../shared/types/ai-models'
import { evaluateModel, type Compatibility, type TorchVariant } from '../../../../shared/ai/compatibility'
import { detectHardware, msvcInstallPath, nvccInfo } from '../../system/hardware'
import { appLog } from '../../logging/app-log'
import { RECIPES } from './models'
import { cdnModelId } from '../../../../shared/ai/model-names'
import { isLockedFileError } from './locked-file'
import { coversFolder, isModelCompatible, missingFolders, type ManifestModel } from '../../../../shared/cdn/manifest'
import { formatBytes } from '../../../../shared/cdn/transfer'
import { DiskSpaceError } from '../../services/download'
import { discardPartials, forgetModel, loadManifest, manifestModel, planFor, syncModelFiles } from './model-store'

/** Paths of the managed AI runtime. */
export const aiRoot = () => path.join(app.getPath('userData'), 'ai')
export const envDir = (id: ManagedModelId) => path.join(aiRoot(), 'envs', id)
export const srcDir = (id: ManagedModelId) => path.join(aiRoot(), 'src', id, RECIPES[id].sourceDir)
export const weightsDir = () => path.join(aiRoot(), 'weights')
const markerFile = (id: ManagedModelId) => path.join(envDir(id), 'formax-installed.json')
export const pythonOf = (id: ManagedModelId) =>
  process.platform === 'win32' ? path.join(envDir(id), 'Scripts', 'python.exe') : path.join(envDir(id), 'bin', 'python')

const UV_ASSETS: Record<string, string> = {
  'win32-x64': 'uv-x86_64-pc-windows-msvc.zip',
  'win32-arm64': 'uv-aarch64-pc-windows-msvc.zip',
  'linux-x64': 'uv-x86_64-unknown-linux-gnu.tar.gz',
  'linux-arm64': 'uv-aarch64-unknown-linux-gnu.tar.gz',
  'darwin-arm64': 'uv-aarch64-apple-darwin.tar.gz',
  'darwin-x64': 'uv-x86_64-apple-darwin.tar.gz',
}
const uvBinary = () => path.join(aiRoot(), 'uv', process.platform === 'win32' ? 'uv.exe' : 'uv')

type Progress = (p: Omit<ModelInstallProgress, 'id' | 'steps'>) => void

class Cancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

/** One install at a time per model; cancel kills the running tool / download. */
const installs = new Map<ManagedModelId, { abort: AbortController; child: ChildProcess | null; discard?: boolean }>()
const errors = new Map<ManagedModelId, string>()

async function exists(p: string) {
  try {
    await fsp.access(p)
    return true
  } catch {
    return false
  }
}

export async function download(url: string, dest: string, signal: AbortSignal, onProgress: (p: number | null) => void) {
  const res = await fetch(url, { signal, redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}): ${url}`)
  const total = Number(res.headers.get('content-length')) || 0
  let received = 0
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength
      onProgress(total ? received / total : null)
      controller.enqueue(chunk)
    },
  })
  await fsp.mkdir(path.dirname(dest), { recursive: true })
  await pipeline(Readable.fromWeb(res.body.pipeThrough(counter) as never), createWriteStream(dest))
}

/** Runs a tool, streaming its last output line to `onLog`. Rejects on non-zero exit or cancel. */
/** Full output of the running install (userData/ai/logs/install-<id>.log): the UI only shows a tail. */
const installLogs = new Map<ManagedModelId, ReturnType<typeof createWriteStream>>()
export const installLogPath = (id: ManagedModelId) => path.join(aiRoot(), 'logs', `install-${id}.log`)

/** Compiler / build lines worth showing when a step fails (nvcc, MSVC, gcc, ninja, pip). */
const ERROR_LINE = /(\berror\b|fatal|FAILED:|unsupported|not found|No such file|cannot open)/i

function run(
  id: ManagedModelId,
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: Record<string, string>; verbatim?: boolean },
  onLog: (line: string) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const state = installs.get(id)
    if (state?.abort.signal.aborted) return reject(new Cancelled())
    const child = spawn(cmd, args, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, windowsHide: true, windowsVerbatimArguments: opts.verbatim ?? false })
    if (state) state.child = child
    let tail = ''
    let pending = ''
    const errorLines: string[] = []
    const sink = installLogs.get(id)
    sink?.write(`\n$ ${path.basename(cmd)} ${args.join(' ')}\n`)
    const onData = (buf: Buffer) => {
      const text = buf.toString()
      sink?.write(text)
      tail = (tail + text).slice(-4000)
      // Keep the first error lines: with ninja the real cause comes long before the final traceback.
      const lines = (pending + text).split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const l of lines) if (errorLines.length < 25 && ERROR_LINE.test(l) && !/^\s*File "/.test(l)) errorLines.push(l.trim().slice(0, 400))
      const line = text.split(/\r?\n|\r/).filter((l) => l.trim()).pop()
      if (line) onLog(line.slice(0, 300))
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on('error', reject)
    child.on('close', (code) => {
      if (state) state.child = null
      if (state?.abort.signal.aborted) return reject(new Cancelled())
      if (code === 0) resolve()
      else {
        const causes = errorLines.length ? `${errorLines.join('\n')}\n…\n` : ''
        reject(new Error(`${path.basename(cmd)} exited with code ${code}\n${causes}${tail.slice(-800)}\n(full log: ${installLogPath(id)})`))
      }
    })
  })
}

export async function extract(archive: string, dest: string) {
  await fsp.mkdir(dest, { recursive: true })
  // bsdtar (bundled with Windows 10+ and macOS) and GNU tar handle .tar.gz; bsdtar also handles .zip.
  await new Promise<void>((resolve, reject) => {
    const child = spawn('tar', ['-xf', archive, '-C', dest], { windowsHide: true })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`tar exited with code ${code}`))))
  })
}

async function findFile(dir: string, name: string): Promise<string | null> {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isFile() && entry.name === name) return p
    if (entry.isDirectory()) {
      const found = await findFile(p, name)
      if (found) return found
    }
  }
  return null
}

async function ensureUv(signal: AbortSignal, onProgress: (p: number | null) => void): Promise<string> {
  const bin = uvBinary()
  if (await exists(bin)) return bin
  const asset = UV_ASSETS[`${process.platform}-${process.arch}`]
  if (!asset) throw new Error(`Unsupported platform: ${process.platform}-${process.arch}`)
  const tmp = path.join(aiRoot(), 'downloads', asset)
  await download(`https://github.com/astral-sh/uv/releases/latest/download/${asset}`, tmp, signal, onProgress)
  const out = path.join(aiRoot(), 'downloads', 'uv')
  await extract(tmp, out)
  const found = await findFile(out, path.basename(bin))
  if (!found) throw new Error('uv binary not found in archive')
  await fsp.mkdir(path.dirname(bin), { recursive: true })
  await fsp.copyFile(found, bin)
  if (process.platform !== 'win32') await fsp.chmod(bin, 0o755)
  return bin
}

interface Marker {
  revision: number
  /** PyTorch build installed (see TorchVariant). */
  variant: TorchVariant | null
}

/** Current install marker (revision 0 = installed before revisions existed), or null if not installed. */
async function readMarker(id: ManagedModelId): Promise<Marker | null> {
  try {
    const m = JSON.parse(await fsp.readFile(markerFile(id), 'utf8')) as Partial<Marker>
    return { revision: typeof m.revision === 'number' ? m.revision : 0, variant: m.variant ?? null }
  } catch {
    return null
  }
}

/** Compatibility of a model with this machine (hardware is cached by detectHardware). */
export async function modelCompatibility(id: ManagedModelId): Promise<Compatibility> {
  return evaluateModel(await detectHardware(), RECIPES[id].info.requirements)
}

/**
 * outdated = older recipe, or installed for other hardware (e.g. the GPU changed):
 * an update repairs it in place, reusing downloads and weights.
 */
function isCurrent(marker: Marker, compat: Compatibility, id: ManagedModelId): boolean {
  return marker.revision >= RECIPES[id].revision && (!compat.variant || marker.variant?.id === compat.variant.id)
}

/** The weight folders a recipe needs (as they sit under weights/ and on the CDN). */
const weightFolders = (id: ManagedModelId) => RECIPES[id].weights.map((w) => w.dir ?? w.repo)

/**
 * Model weights come only from the ForMax CDN (ADR 0047): users never need a Hugging Face token.
 * Developers can still try a model before it is published with FORMAX_DEV_HF=1 and their own
 * HF_TOKEN in the environment; packaged builds ignore it.
 */
const devHuggingFace = () => !app.isPackaged && process.env.FORMAX_DEV_HF === '1'

/** Is every weight folder of the model on the CDN? From the cached manifest: null = not known yet (no manifest so far). */
async function isPublished(id: ManagedModelId): Promise<boolean | null> {
  const manifest = await loadManifest({ network: false }).catch(() => null)
  if (!manifest) return null
  return missingFolders(manifest.models.find((m) => m.id === cdnModelId(id)) ?? null, weightFolders(id)).length === 0
}

export async function modelStatus(id: ManagedModelId, running: boolean, compat?: Compatibility): Promise<ModelStatus> {
  if (installs.has(id)) return { id, state: 'installing', running }
  const error = errors.get(id)
  if (error) return { id, state: 'error', running, error }
  const marker = await readMarker(id)
  if (!marker) {
    const published = await isPublished(id)
    return { id, state: 'not-installed', running, ...(published === false && !devHuggingFace() ? { published: false } : {}) }
  }
  if (!isCurrent(marker, compat ?? (await modelCompatibility(id)), id)) return { id, state: 'outdated', running }
  // Newer files on the CDN do not stop the model from running: the update is offered, not forced.
  // Read from the cached manifest only: listing models never waits for the network.
  const cdn = await planFor(id, { network: false }).catch(() => null)
  const pending = cdn && (cdn.plan.state === 'missing' || cdn.plan.state === 'outdated')
  return { id, state: 'installed', running, ...(pending ? { update: { version: cdn.model.version, bytes: cdn.plan.bytes, required: cdn.model.required } } : {}) }
}

/** Installed with the current recipe for this hardware (an outdated install must be updated before running). */
export async function isInstalled(id: ManagedModelId): Promise<boolean> {
  const marker = await readMarker(id)
  return !!marker && isCurrent(marker, await modelCompatibility(id), id)
}

/** PyTorch build the model was installed with (decides the device the engine uses). */
export async function installedVariant(id: ManagedModelId): Promise<TorchVariant | null> {
  return (await readMarker(id))?.variant ?? null
}

/** Helper scripts shipped with the app (same folder as the engine scripts). */
const helperScriptsDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'resources', 'ai-engines') : path.join(app.getAppPath(), 'resources', 'ai-engines'))

const STEPS = ['uv', 'python', 'venv', 'source', 'torch', 'requirements', 'packages', 'build', 'weights'] as const

export async function installModel(id: ManagedModelId, report: (p: ModelInstallProgress) => void): Promise<void> {
  if (installs.has(id)) return
  const recipe = RECIPES[id]
  const abort = new AbortController()
  installs.set(id, { abort, child: null })
  errors.delete(id)
  let step = 0
  const progress: Progress = (p) => report({ id, steps: STEPS.length, ...p })
  const begin = (name: (typeof STEPS)[number]) => {
    step = STEPS.indexOf(name) + 1
    progress({ stepKey: `aiModels.steps.${name}`, step, progress: null })
    appLog('info', 'ai', `${id}: install step ${step}/${STEPS.length} (${name})`)
  }
  const log = (line: string) => {
    progress({ stepKey: `aiModels.steps.${STEPS[step - 1]}`, step, progress: null, log: line })
    appLog('debug', 'ai', `${id} install: ${line}`)
  }
  appLog('info', 'ai', `${id}: install started`)

  await fsp.mkdir(path.dirname(installLogPath(id)), { recursive: true })
  const logFile = createWriteStream(installLogPath(id), { flags: 'w' })
  logFile.write(`ForMax install log · ${id} · ${new Date().toISOString()}\n`)
  installLogs.set(id, logFile)
  try {
    // Never install something that cannot run here; the variant decides the PyTorch build.
    const compat = await modelCompatibility(id)
    const variant = compat.variant
    if (!variant) {
      const reasons = compat.issues.filter((i) => i.severity === 'block').map((i) => i.key).join(', ')
      throw new Error(`MODEL_UNSUPPORTED: ${reasons}`)
    }

    /** Files the CDN serves for this model: downloaded, verified and recorded. null = the CDN has none. */
    const cdnFiles = async (): Promise<ManifestModel | null> => {
      const entry = await manifestModel(id)
      if (!entry || !isModelCompatible(entry, app.getVersion())) return null
      try {
        await syncModelFiles(entry, {
          signal: abort.signal,
          onProgress: (d) => progress({ stepKey: 'aiModels.steps.weights', step, progress: d.total ? d.received / d.total : null, download: d }),
        })
      } catch (err) {
        if (abort.signal.aborted) throw new Cancelled()
        if (err instanceof DiskSpaceError) throw new Error(`Not enough free disk space: ${formatBytes(err.needed)} needed, ${formatBytes(err.free)} free`)
        throw err
      }
      return entry
    }

    // Already installed with the current recipe: only the model files can be behind (CDN update).
    const marker = await readMarker(id)
    if (marker && isCurrent(marker, compat, id)) {
      begin('weights')
      await cdnFiles()
      appLog('info', 'ai', `${id}: model files updated`)
      return
    }

    // Only from the CDN: say so before building an environment that could never get its weights.
    if (!devHuggingFace()) {
      const manifest = await loadManifest()
      if (!manifest) throw new Error('CDN_UNREACHABLE: the ForMax model server could not be reached')
      const missing = missingFolders(manifest.models.find((m) => m.id === cdnModelId(id)) ?? null, weightFolders(id))
      if (missing.length) throw new Error(`MODEL_NOT_PUBLISHED: ${missing.join(', ')}`)
    }

    begin('uv')
    const uv = await ensureUv(abort.signal, (p) => progress({ stepKey: 'aiModels.steps.uv', step, progress: p }))
    const uvEnv = { UV_PYTHON_INSTALL_DIR: path.join(aiRoot(), 'python'), UV_CACHE_DIR: path.join(aiRoot(), 'cache') }

    begin('python')
    await run(id, uv, ['python', 'install', recipe.python], { env: uvEnv }, log)

    begin('venv')
    const py = pythonOf(id)
    // An environment left by an earlier attempt is reused as it is: `uv venv` would rewrite its
    // python.exe, and Windows refuses while anything holds that file open (a process of the earlier
    // attempt, or the antivirus scanning it): "Access is denied (os error 5)".
    if (!(await exists(py))) {
      // --allow-existing: a half-made folder is completed instead of failing.
      for (let attempt = 1; ; attempt++) {
        try {
          await run(id, uv, ['venv', '--allow-existing', '--python', recipe.python, envDir(id)], { env: uvEnv }, log)
          break
        } catch (err) {
          if (attempt >= 4 || !isLockedFileError(err)) throw err
          log(`The new environment is locked (antivirus?), retrying in ${attempt * 3} s`)
          await new Promise((r) => setTimeout(r, attempt * 3000))
        }
      }
    }

    begin('source')
    if (recipe.sourceZip) {
      const zip = path.join(aiRoot(), 'downloads', `${id}.zip`)
      await download(recipe.sourceZip, zip, abort.signal, (p) => progress({ stepKey: 'aiModels.steps.source', step, progress: p }))
      const srcRoot = path.join(aiRoot(), 'src', id)
      await fsp.rm(srcRoot, { recursive: true, force: true })
      await extract(zip, srcRoot)
      // A commit archive unpacks to "<repo>-<sha>": keep the recipe's fixed folder name.
      if (!(await exists(srcDir(id)))) {
        const dirs = (await fsp.readdir(srcRoot, { withFileTypes: true })).filter((d) => d.isDirectory())
        if (dirs.length === 1) await fsp.rename(path.join(srcRoot, dirs[0]!.name), srcDir(id))
      }
      // Submodules: an archive leaves their folders empty; unpack each one's own archive into place.
      for (const [i, sub] of (recipe.submodules ?? []).entries()) {
        const subZip = path.join(aiRoot(), 'downloads', `${id}-sub${i}.zip`)
        await download(sub.zip, subZip, abort.signal, () => undefined)
        const tmp = path.join(aiRoot(), 'downloads', `${id}-sub${i}`)
        await fsp.rm(tmp, { recursive: true, force: true })
        await extract(subZip, tmp)
        const top = (await fsp.readdir(tmp, { withFileTypes: true })).filter((d) => d.isDirectory())
        const from = top.length === 1 ? path.join(tmp, top[0]!.name) : tmp
        const dest = path.join(srcDir(id), sub.path)
        await fsp.rm(dest, { recursive: true, force: true })
        await fsp.mkdir(path.dirname(dest), { recursive: true })
        await fsp.cp(from, dest, { recursive: true })
        await fsp.rm(tmp, { recursive: true, force: true })
        log(`submodule ${sub.path}`)
      }
    } else {
      // Pip-only models: an empty working folder (the engine runs with it as cwd).
      await fsp.mkdir(srcDir(id), { recursive: true })
    }

    begin('torch')
    // --upgrade replaces a torch build made for other hardware (e.g. cu124 → cu128, cuda → cpu).
    const torchPkgs = ['torch', 'torchvision', ...(recipe.torchExtras[variant.backend] ?? [])]
    const index = variant.index ? ['--index-url', variant.index] : []
    await run(id, uv, ['pip', 'install', '--upgrade', '--python', py, ...torchPkgs, ...index], { env: uvEnv }, log)

    begin('requirements')
    const req = path.join(srcDir(id), 'requirements.txt')
    if (!recipe.skipRequirements && (await exists(req))) await run(id, uv, ['pip', 'install', '--python', py, '-r', req], { env: uvEnv, cwd: srcDir(id) }, log)

    begin('packages')
    const packages = [...recipe.extraPackages, ...(recipe.backendPackages?.[variant.backend] ?? [])]
    if (packages.length) await run(id, uv, ['pip', 'install', '--python', py, ...packages], { env: uvEnv }, log)
    if (recipe.noDepsPackages?.length) await run(id, uv, ['pip', 'install', '--no-deps', '--python', py, ...recipe.noDepsPackages], { env: uvEnv }, log)
    if (recipe.editable) await run(id, uv, ['pip', 'install', '--python', py, '-e', srcDir(id)], { env: uvEnv, cwd: srcDir(id) }, log)

    begin('build')
    for (const patch of recipe.patches ?? []) {
      const file = path.join(srcDir(id), patch.file)
      const text = (await fsp.readFile(file, 'utf8')).replace(/\r\n/g, '\n')
      if (text.includes(patch.replace)) continue
      if (!text.includes(patch.find)) {
        log(`patch skipped (source changed): ${patch.file}`)
        installLogs.get(id)?.write(`\n[patch skipped] ${patch.file}: ${patch.why}\n`)
        continue
      }
      await fsp.writeFile(file, text.replace(patch.find, patch.replace))
      installLogs.get(id)?.write(`\n[patched] ${patch.file}: ${patch.why}\n`)
    }
    if (recipe.buildSteps?.length) {
      // CUDA/C++ extensions: point the build at the CUDA Toolkit, and on Windows run it inside
      // the Visual Studio environment (nvcc needs cl.exe on PATH).
      const cuda = await nvccInfo()
      const buildEnv: Record<string, string> = { ...(cuda?.home ? { CUDA_HOME: cuda.home } : {}), DISTUTILS_USE_SDK: '1' }
      const vs = await msvcInstallPath()
      for (const step of recipe.buildSteps) {
        // "{scripts}" = ForMax's helper scripts (resources/ai-engines), e.g. build_git_extension.py.
        const b = { ...step, args: step.args.map((a) => a.replaceAll('{scripts}', helperScriptsDir())) }
        const cwd = path.join(srcDir(id), b.cwd)
        if (process.platform === 'win32' && vs) {
          const vcvars = path.join(vs, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat')
          const cmdline = `call "${vcvars}" >nul && "${py}" ${b.args.map((a) => `"${a}"`).join(' ')}`
          await run(id, 'cmd.exe', ['/d', '/s', '/c', `"${cmdline}"`], { cwd, env: buildEnv, verbatim: true }, log)
        } else {
          await run(id, py, b.args, { cwd, env: buildEnv }, log)
        }
      }
    }

    begin('weights')
    const served = await cdnFiles()
    for (const w of recipe.weights) {
      // Folders the CDN serves are done. From the origin only when the manifest says so (models the
      // owner does not host, e.g. Image Max) or in development (FORMAX_DEV_HF=1).
      if (served && coversFolder(served, w.dir ?? w.repo)) continue
      const fromOrigin = served?.source === 'origin'
      if (!fromOrigin && !devHuggingFace()) throw new Error(`MODEL_NOT_PUBLISHED: ${w.dir ?? w.repo}`)
      const script = [
        'from huggingface_hub import snapshot_download',
        `snapshot_download(repo_id=${JSON.stringify(w.repo)}, local_dir=${JSON.stringify(path.join(weightsDir(), w.dir ?? w.repo))}` +
          (w.repoType ? `, repo_type=${JSON.stringify(w.repoType)}` : '') +
          ((w.patterns?.length ?? 0) || w.subfolders.length ? `, allow_patterns=${JSON.stringify([...(w.patterns ?? []), ...w.subfolders.map((s) => `${s}/*`)])}` : '') +
          ')',
      ].join('\n')
      log(fromOrigin ? `${w.dir ?? w.repo}: downloading from its origin (Hugging Face)` : `${w.dir ?? w.repo}: not on the CDN, downloading from Hugging Face (FORMAX_DEV_HF, development only)`)
      // Origin models are public: no token. In development, the developer's own (environment only, never stored).
      const token = fromOrigin ? undefined : process.env.HF_TOKEN?.trim()
      await run(id, py, ['-c', script], { env: { HF_HUB_DISABLE_TELEMETRY: '1', ...(token ? { HF_TOKEN: token } : {}) } }, log)
    }

    await fsp.writeFile(markerFile(id), JSON.stringify({ installedAt: new Date().toISOString(), recipe: id, revision: recipe.revision, variant }), 'utf8')
    appLog('info', 'ai', `${id}: install finished (revision ${recipe.revision}, ${variant})`)
  } catch (err) {
    if (!(err instanceof Cancelled)) errors.set(id, err instanceof Error ? err.message : String(err))
    appLog(err instanceof Cancelled ? 'info' : 'error', 'ai', `${id}: install ${err instanceof Cancelled ? 'cancelled' : `failed: ${err instanceof Error ? err.message : String(err)}`}`)
    logFile.write(`\n[failed] ${err instanceof Error ? err.message : String(err)}\n`)
    throw err
  } finally {
    // Cancelled for good (not paused): the partial downloads go once nothing is writing them.
    if (installs.get(id)?.discard) {
      const entry = await manifestModel(id, { network: false }).catch(() => null)
      if (entry) await discardPartials(entry).catch(() => {})
    }
    installs.delete(id)
    installLogs.delete(id)
    logFile.end()
  }
}

/**
 * Required models (manifest `required: true`) that are missing or outdated. Asks the CDN; with no
 * connection and no cached manifest the answer is "none", so the app starts quietly offline.
 */
export async function requiredModels(): Promise<RequiredModelInfo[]> {
  const out: RequiredModelInfo[] = []
  for (const id of Object.keys(RECIPES) as ManagedModelId[]) {
    const cdn = await planFor(id, { network: true }).catch(() => null)
    if (!cdn?.model.required || cdn.plan.state === 'incompatible' || installs.has(id)) continue
    const compat = await modelCompatibility(id)
    // A model this machine cannot run is never downloaded on its own.
    if (!compat.variant) continue
    const marker = await readMarker(id)
    if (!marker || !isCurrent(marker, compat, id)) out.push({ id, action: 'install', bytes: cdn.plan.bytes })
    else if (cdn.plan.state !== 'current') out.push({ id, action: 'update', bytes: cdn.plan.bytes })
  }
  return out
}

/**
 * Stops a running install. Partial downloads stay on disk so installing again continues where it
 * stopped (pause); `discard` deletes them (cancel for good).
 */
export function cancelInstall(id: ManagedModelId, discard = false): void {
  const state = installs.get(id)
  if (!state) return
  if (discard) state.discard = true
  state.abort.abort()
  state.child?.kill()
}

/** Removes the model's environment and source (weights and the shared uv/python stay for reuse). */
export async function removeModel(id: ManagedModelId): Promise<void> {
  cancelInstall(id)
  errors.delete(id)
  await fsp.rm(envDir(id), { recursive: true, force: true })
  await fsp.rm(path.join(aiRoot(), 'src', id), { recursive: true, force: true })
  for (const w of RECIPES[id].weights) await fsp.rm(path.join(weightsDir(), w.dir ?? w.repo), { recursive: true, force: true })
  const entry = await manifestModel(id, { network: false }).catch(() => null)
  if (entry) {
    await discardPartials(entry)
    for (const f of entry.files) await fsp.rm(path.join(weightsDir(), ...f.path.split('/')), { force: true })
  }
  await forgetModel(id)
}
