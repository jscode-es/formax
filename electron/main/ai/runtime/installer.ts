import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, promises as fsp } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ManagedModelId, ModelInstallProgress, ModelStatus } from '../../../../shared/types/ai-models'
import { evaluateModel, type Compatibility, type TorchVariant } from '../../../../shared/ai/compatibility'
import { detectHardware, msvcInstallPath, nvccInfo } from '../../system/hardware'
import { appLog } from '../../logging/app-log'
import { RECIPES } from './models'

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
const installs = new Map<ManagedModelId, { abort: AbortController; child: ChildProcess | null }>()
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

export async function modelStatus(id: ManagedModelId, running: boolean, compat?: Compatibility): Promise<ModelStatus> {
  if (installs.has(id)) return { id, state: 'installing', running }
  const error = errors.get(id)
  if (error) return { id, state: 'error', running, error }
  const marker = await readMarker(id)
  if (!marker) return { id, state: 'not-installed', running }
  return { id, state: isCurrent(marker, compat ?? (await modelCompatibility(id)), id) ? 'installed' : 'outdated', running }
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

    begin('uv')
    const uv = await ensureUv(abort.signal, (p) => progress({ stepKey: 'aiModels.steps.uv', step, progress: p }))
    const uvEnv = { UV_PYTHON_INSTALL_DIR: path.join(aiRoot(), 'python'), UV_CACHE_DIR: path.join(aiRoot(), 'cache') }

    begin('python')
    await run(id, uv, ['python', 'install', recipe.python], { env: uvEnv }, log)

    begin('venv')
    // --allow-existing: updating an install keeps the venv and only changes what the recipe changed.
    await run(id, uv, ['venv', '--allow-existing', '--python', recipe.python, envDir(id)], { env: uvEnv }, log)
    const py = pythonOf(id)

    begin('source')
    const zip = path.join(aiRoot(), 'downloads', `${id}.zip`)
    await download(recipe.sourceZip, zip, abort.signal, (p) => progress({ stepKey: 'aiModels.steps.source', step, progress: p }))
    await fsp.rm(path.join(aiRoot(), 'src', id), { recursive: true, force: true })
    await extract(zip, path.join(aiRoot(), 'src', id))

    begin('torch')
    // --upgrade replaces a torch build made for other hardware (e.g. cu124 → cu128, cuda → cpu).
    const torchPkgs = ['torch', 'torchvision', ...(recipe.torchExtras[variant.backend] ?? [])]
    const index = variant.index ? ['--index-url', variant.index] : []
    await run(id, uv, ['pip', 'install', '--upgrade', '--python', py, ...torchPkgs, ...index], { env: uvEnv }, log)

    begin('requirements')
    const req = path.join(srcDir(id), 'requirements.txt')
    if (!recipe.skipRequirements && (await exists(req))) await run(id, uv, ['pip', 'install', '--python', py, '-r', req], { env: uvEnv, cwd: srcDir(id) }, log)

    begin('packages')
    if (recipe.extraPackages.length) await run(id, uv, ['pip', 'install', '--python', py, ...recipe.extraPackages], { env: uvEnv }, log)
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
      for (const b of recipe.buildSteps) {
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
    for (const w of recipe.weights) {
      const script = [
        'from huggingface_hub import snapshot_download',
        `snapshot_download(repo_id=${JSON.stringify(w.repo)}, local_dir=${JSON.stringify(path.join(weightsDir(), w.repo))}` +
          ((w.patterns?.length ?? 0) || w.subfolders.length ? `, allow_patterns=${JSON.stringify([...(w.patterns ?? []), ...w.subfolders.map((s) => `${s}/*`)])}` : '') +
          ')',
      ].join('\n')
      await run(id, py, ['-c', script], { env: { HF_HUB_DISABLE_TELEMETRY: '1' } }, log)
    }

    await fsp.writeFile(markerFile(id), JSON.stringify({ installedAt: new Date().toISOString(), recipe: id, revision: recipe.revision, variant }), 'utf8')
    appLog('info', 'ai', `${id}: install finished (revision ${recipe.revision}, ${variant})`)
  } catch (err) {
    if (!(err instanceof Cancelled)) errors.set(id, err instanceof Error ? err.message : String(err))
    appLog(err instanceof Cancelled ? 'info' : 'error', 'ai', `${id}: install ${err instanceof Cancelled ? 'cancelled' : `failed: ${err instanceof Error ? err.message : String(err)}`}`)
    logFile.write(`\n[failed] ${err instanceof Error ? err.message : String(err)}\n`)
    throw err
  } finally {
    installs.delete(id)
    installLogs.delete(id)
    logFile.end()
  }
}

export function cancelInstall(id: ManagedModelId): void {
  const state = installs.get(id)
  if (!state) return
  state.abort.abort()
  state.child?.kill()
}

/** Removes the model's environment and source (weights and the shared uv/python stay for reuse). */
export async function removeModel(id: ManagedModelId): Promise<void> {
  cancelInstall(id)
  errors.delete(id)
  await fsp.rm(envDir(id), { recursive: true, force: true })
  await fsp.rm(path.join(aiRoot(), 'src', id), { recursive: true, force: true })
  for (const w of RECIPES[id].weights) await fsp.rm(path.join(weightsDir(), w.repo), { recursive: true, force: true })
}
