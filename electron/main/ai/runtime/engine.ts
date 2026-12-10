import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, promises as fsp, type WriteStream } from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { decodeBytes, parseEngineLine, toGenerationEvent, type GenerationEvent } from '../../../../shared/ai/engine-protocol'
import type { AiGenerateRequest, AiImageRequest, AiMotionRequest, AiPartsRequest, AiPoseRequest, AiTextureRequest } from '../../../../shared/types/ai'
import type { ManagedModelId } from '../../../../shared/types/ai-models'
import { aiRoot, installedVariant, isInstalled, pythonOf, srcDir, weightsDir } from './installer'
import { RECIPES } from './models'
import { enginesToStop } from './engine-policy'
import { appLog } from '../../logging/app-log'

/**
 * Managed model engines: one hidden Python process per model, talking the
 * JSON-lines protocol of shared/ai/engine-protocol.ts over stdio (no ports, no
 * servers). Weights stay loaded between generations; the process stops on quit.
 */
interface Pending {
  onEvent: (event: GenerationEvent) => void
  resolve: (glb: Uint8Array) => void
  reject: (err: Error) => void
}

interface Engine {
  child: ChildProcess
  ready: Promise<void>
  pending: Map<string, Pending>
  log: WriteStream
}

const engines = new Map<ManagedModelId, Engine>()
/** First start loads weights into GPU memory (and may finish downloads): allow a generous timeout. */
const READY_TIMEOUT_MS = 15 * 60 * 1000

/** Engine scripts ship in resources/ai-engines (extraResources in production). */
export function engineScriptsDir(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'resources', 'ai-engines') : path.join(app.getAppPath(), 'resources', 'ai-engines')
}

const logPath = (id: ManagedModelId) => path.join(aiRoot(), 'logs', `${id}.log`)

export const isRunning = (id: ManagedModelId) => engines.has(id)

/** Starts the model engine if needed and waits until its weights are loaded. */
export async function ensureEngine(id: ManagedModelId): Promise<Engine> {
  const existing = engines.get(id)
  if (existing && existing.child.exitCode === null) {
    await existing.ready
    return existing
  }
  if (!(await isInstalled(id))) throw new Error('MODEL_NOT_INSTALLED')
  // One model on the GPU at a time: idle engines free their VRAM before this one loads (engine-policy.ts).
  for (const other of enginesToStop([...engines].map(([eid, e]) => ({ id: eid, busy: e.pending.size > 0 })), id)) stopEngine(other)

  const backend = (await installedVariant(id))?.backend ?? 'cpu'
  const { script, args, env } = RECIPES[id].start(weightsDir(), backend)
  const scriptPath = path.join(engineScriptsDir(), script)
  await fsp.mkdir(path.join(aiRoot(), 'logs'), { recursive: true })
  const log = createWriteStream(logPath(id), { flags: 'a' })
  log.write(`\n--- ${new Date().toISOString()} start ${scriptPath}\n`)
  appLog('info', 'ai', `${id}: starting engine (${script})`)

  const child = spawn(pythonOf(id), ['-u', scriptPath, ...args], {
    cwd: srcDir(id),
    env: { ...process.env, ...env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', HF_HUB_DISABLE_TELEMETRY: '1' },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stderr?.pipe(log, { end: false })
  // Keep the tail of stderr to report the real cause if the engine dies.
  const tail: string[] = []
  child.stderr?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (!line.trim()) continue
      tail.push(line.length > 400 ? `${line.slice(0, 400)}…` : line)
      if (tail.length > 40) tail.shift()
      // Library output (progress bars, warnings) as detail; Python errors stand out.
      const isError = /^[A-Za-z_.]*(Error|Exception)\b|Traceback \(most recent call last\)/.test(line.trim())
      appLog(isError ? 'error' : 'debug', 'ai', `${id}: ${line.length > 400 ? `${line.slice(0, 400)}…` : line}`)
    }
  })

  const pending = new Map<string, Pending>()
  let markReady!: () => void
  let failReady!: (err: Error) => void
  const ready = new Promise<void>((resolve, reject) => {
    markReady = resolve
    failReady = reject
  })
  const engine: Engine = { child, ready, pending, log }
  engines.set(id, engine)

  const timer = setTimeout(() => failReady(new Error('AI engine did not start in time')), READY_TIMEOUT_MS)
  ready.then(
    () => clearTimeout(timer),
    () => {
      clearTimeout(timer)
      stopEngine(id)
    },
  )

  readline.createInterface({ input: child.stdout!, crlfDelay: Infinity }).on('line', (line) => {
    let msg
    try {
      msg = parseEngineLine(line)
    } catch (err) {
      log.write(`[protocol] invalid message: ${(err as Error).message}\n`)
      return
    }
    if (!msg) {
      if (line.trim()) log.write(`${line}\n`)
      return
    }
    switch (msg.type) {
      case 'ready':
        markReady()
        appLog('info', 'ai', `${id}: engine ready`)
        break
      case 'log':
        log.write(`[engine] ${msg.message}\n`)
        appLog('info', 'ai', `${id}: ${msg.message}`)
        break
      case 'result': {
        const job = pending.get(msg.jobId)
        pending.delete(msg.jobId)
        const glb = decodeBytes(msg.glb)
        job?.resolve(glb)
        appLog('info', 'ai', `${id}: job ${msg.jobId} finished (${(glb.byteLength / 1048576).toFixed(1)} MB)`)
        break
      }
      case 'error': {
        const job = pending.get(msg.jobId)
        pending.delete(msg.jobId)
        job?.reject(new Error(msg.message))
        appLog(msg.message === 'cancelled' ? 'info' : 'error', 'ai', `${id}: job ${msg.jobId} ${msg.message === 'cancelled' ? 'cancelled' : `failed: ${msg.message}`}`)
        break
      }
      case 'stats':
        appLog('info', 'ai', `${id}: job ${msg.jobId} took ${msg.seconds.toFixed(1)} s in the engine${msg.peakVramGb === null ? '' : `, peak VRAM ${msg.peakVramGb.toFixed(2)} GB`}`)
        pending.get(msg.jobId)?.onEvent(msg)
        break
      default: {
        const job = pending.get(msg.jobId)
        if (!job) break
        try {
          const event = toGenerationEvent(msg)
          if (event) job.onEvent(event)
        } catch (err) {
          // A bad preview payload must never break the generation.
          log.write(`[protocol] dropped event: ${(err as Error).message}\n`)
        }
      }
    }
  })

  child.on('exit', (code) => {
    // Last Python exception line (e.g. "RuntimeError: …"), if any.
    const cause = [...tail].reverse().find((l) => /^[A-Za-z_.]*(Error|Exception)\b/.test(l.trim()))?.trim()
    const err = new Error(`AI engine exited (code ${code})${cause ? `: ${cause}` : ''}. See ${logPath(id)}`)
    failReady(err)
    for (const job of pending.values()) job.reject(err)
    pending.clear()
    if (engines.get(id)?.child === child) engines.delete(id)
    log.end(`--- exit ${code}\n`)
    appLog(code === 0 || code === null ? 'info' : 'error', 'ai', `${id}: engine stopped (code ${code})${cause ? `: ${cause}` : ''}`)
  })
  child.on('error', (err) => failReady(err))

  await ready
  return engine
}

/**
 * Runs one job on the model engine and resolves with the resulting GLB. Cancelling stops
 * waiting at once and asks the engine to stop at its next checkpoint.
 */
async function runEngineJob(
  id: ManagedModelId,
  jobId: string,
  payload: Record<string, unknown>,
  onEvent: (event: GenerationEvent) => void,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const engine = await ensureEngine(id)
  if (signal.aborted) throw new Error('cancelled')
  return new Promise<Uint8Array>((resolve, reject) => {
    const onAbort = () => {
      engine.pending.delete(jobId)
      engine.child.stdin?.write(`${JSON.stringify({ type: 'cancel', jobId })}\n`)
      reject(new Error('cancelled'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    const done = () => signal.removeEventListener('abort', onAbort)
    engine.pending.set(jobId, {
      onEvent,
      resolve: (glb) => {
        done()
        resolve(glb)
      },
      reject: (err) => {
        done()
        reject(err)
      },
    })
    engine.child.stdin?.write(`${JSON.stringify({ type: 'generate', jobId, ...payload })}\n`)
  })
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

/** Shape generation from images (task "shape"). */
export function generateWithEngine(id: ManagedModelId, request: AiGenerateRequest, onEvent: (event: GenerationEvent) => void, signal: AbortSignal) {
  return runEngineJob(
    id,
    request.jobId,
    {
      task: 'shape',
      mode: request.mode,
      prompt: request.prompt,
      negative: request.negative,
      params: request.params,
      images: request.images.map((img) => ({ view: img.view, mime: img.mime, data: b64(img.data) })),
    },
    onEvent,
    signal,
  )
}

/** Draws a reference image (PNG) from a description (task "image", Hunyuan3D-2 engine). */
export function imageWithEngine(id: ManagedModelId, request: AiImageRequest, onEvent: (event: GenerationEvent) => void, signal: AbortSignal) {
  const params = { seed: request.seed, ...(request.size ? { size: request.size } : {}), ...(request.styleImage ? { styleStrength: request.styleStrength ?? 0.6 } : {}) }
  const style = request.styleImage ? { style_image: { mime: request.styleImage.mime, data: b64(request.styleImage.data) } } : {}
  return runEngineJob(id, request.jobId, { task: 'image', prompt: request.prompt, negative: request.negative, params, ...style }, onEvent, signal)
}

/** Reads an actor's joints from a video file (task "pose"): JSON bytes (ForMax Motion). */
export function poseWithEngine(id: ManagedModelId, request: AiPoseRequest, onEvent: (event: GenerationEvent) => void, signal: AbortSignal) {
  return runEngineJob(id, request.jobId, { task: 'pose', video: request.video, params: { maxSeconds: request.maxSeconds ?? 30 } }, onEvent, signal)
}

/** Parts of a mesh (task "parts", ForMax Parts): JSON labels ("segment") or a GLB of parts ("complete"). */
export function partsWithEngine(id: ManagedModelId, request: AiPartsRequest, onEvent: (event: GenerationEvent) => void, signal: AbortSignal) {
  return runEngineJob(id, request.jobId, { task: 'parts', mode: request.mode, mesh: b64(request.mesh), params: request.params }, onEvent, signal)
}

/** Motion from a description (task "motion", ForMax Motion Text): JSON of SMPL-H joints per frame. */
export function motionWithEngine(id: ManagedModelId, request: AiMotionRequest, onEvent: (event: GenerationEvent) => void, signal: AbortSignal) {
  return runEngineJob(id, request.jobId, { task: 'motion', prompt: request.prompt, params: { seconds: request.seconds, seed: request.seed } }, onEvent, signal)
}

/** Textures an existing mesh (GLB) from a reference image (task "texture"). */
export function textureWithEngine(id: ManagedModelId, request: AiTextureRequest, onEvent: (event: GenerationEvent) => void, signal: AbortSignal) {
  return runEngineJob(
    id,
    request.jobId,
    { task: 'texture', mesh: b64(request.mesh), params: request.params, images: request.image ? [{ view: 'front', mime: request.image.mime, data: b64(request.image.data) }] : [] },
    onEvent,
    signal,
  )
}

export function stopEngine(id: ManagedModelId): void {
  const engine = engines.get(id)
  if (!engine) return
  engines.delete(id)
  engine.child.stdin?.end() // the engine exits when stdin closes…
  setTimeout(() => engine.child.exitCode === null && engine.child.kill(), 3000) // …or is killed
}

export function stopAllEngines(): void {
  for (const id of [...engines.keys()]) stopEngine(id)
}

app.on('before-quit', stopAllEngines)
