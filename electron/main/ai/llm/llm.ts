/**
 * Local language model for the assistant: llama.cpp's llama-server (MIT) plus a GGUF model chosen
 * by tier (ADR 0044: Qwen3.5 2B/4B/9B and Qwen4-35B-A3B, all Apache 2.0; catalog in
 * shared/ai/llm-catalog.ts). Downloaded on demand into userData/ai/llm, verified (pinned SHA-256
 * for the runtime; size + SHA-256 from the ForMax CDN manifest for each model file, ADR 0047), and
 * run on 127.0.0.1 only. Works on any machine: CPU everywhere, Metal on Apple, Vulkan on GPUs.
 */
import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, promises as fsp } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { LLM_MODELS, LLM_TIERS, llmFiles, llmFit, llmSizeBytes, resolveLlmTier, type LlmChoice, type LlmModel } from '../../../../shared/ai/llm-catalog'
import type { LlmChatRequest, LlmChatResponse, LlmProgress, LlmStatus } from '../../../../shared/types/llm'
import type { HardwareProfile } from '../../../../shared/types/system'
import { detectHardware } from '../../system/hardware'
import { aiRoot } from '../runtime/installer'
import { loadManifest } from '../runtime/model-store'

/** Recent enough for Qwen3.5 and Qwen4 (hybrid Gated DeltaNet attention, released 2026-12-04). */
const RUNTIME_VERSION = 'b13101'
const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${RUNTIME_VERSION}`

/** llama.cpp builds (SHA-256 from the GitHub release API, checked on download). */
const RUNTIMES: Record<string, { file: string; sha256: string; backend: LlmStatus['backend'] }> = {
  'win32-x64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-win-cpu-x64.zip`, sha256: 'f53384e7015b1936c7c36703b895dff22c3d1bb43f6437ee54e95d29204e3cfc', backend: 'cpu' },
  'win32-x64-vulkan': { file: `llama-${RUNTIME_VERSION}-bin-win-vulkan-x64.zip`, sha256: '48bc017923cc5ea55587de306ffabb9197af9df288eeb91b043df110f67ad578', backend: 'vulkan' },
  'win32-arm64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-win-cpu-arm64.zip`, sha256: 'b463b5ed4eb6ab5da7dd50dfa6fda8065b262a0e780f0794c16aad7bb5320a9e', backend: 'cpu' },
  'darwin-arm64-metal': { file: `llama-${RUNTIME_VERSION}-bin-macos-arm64.tar.gz`, sha256: '48871cb849a7a1154adc984e956b001ca83a98d583254c6c29417a21305595a1', backend: 'metal' },
  'darwin-x64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-macos-x64.tar.gz`, sha256: '9ab5f4feed474e904a45bf36602f757f9567bfa57ab38399539bd6d7ff644f16', backend: 'cpu' },
  'linux-x64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-ubuntu-x64.tar.gz`, sha256: 'ffb23bb2ce2d7c55f334622f0fde589bb83d736bdbf4663ac91896bc06dd1f73', backend: 'cpu' },
  'linux-x64-vulkan': { file: `llama-${RUNTIME_VERSION}-bin-ubuntu-vulkan-x64.tar.gz`, sha256: '23e72df0717ae62589f03a8b9e23191dca8ef17d6d7015c733c797e4e48ae9a2', backend: 'vulkan' },
  'linux-arm64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-ubuntu-arm64.tar.gz`, sha256: '9cd7c258e96383bfa8fa3f85518ca500da78ddf52f7010b9f472a5e92108208e', backend: 'cpu' },
}

/** Before ADR 0044 the assistant used one model file here; removed once a new model is installed. */
const LEGACY_MODEL_FILE = 'qwen2.5-1.5b-instruct-q4_k_m.gguf'

const llmDir = () => path.join(aiRoot(), 'llm')
const runtimeDir = (key: string) => path.join(llmDir(), 'runtime', `${RUNTIME_VERSION}-${key}`)
const modelDir = (m: LlmModel) => path.join(llmDir(), 'models', m.id)
const filePath = (m: LlmModel, repoPath: string) => path.join(modelDir(m), path.basename(repoPath))
const MANIFEST = 'installed.json'

let server: { child: ChildProcess; port: number; modelId: string } | null = null
let starting: Promise<number> | null = null
let downloading: AbortController | null = null
let lastError: string | undefined
let choice: LlmChoice = 'auto'
let hardware: HardwareProfile | null | undefined

async function hw(): Promise<HardwareProfile | null> {
  if (hardware === undefined) hardware = await detectHardware().catch(() => null)
  return hardware
}

async function currentModel(): Promise<LlmModel> {
  return LLM_MODELS[resolveLlmTier(choice, await hw())]
}

/** Settings › AI changed the model: stop the server if it runs another one. */
export async function setLlmChoice(next: LlmChoice): Promise<void> {
  choice = next
  const model = await currentModel()
  if (server && server.modelId !== model.id) stopLlm()
}

/** Sizes verified at download time (from the CDN manifest, so a re-published file still checks). */
async function manifest(m: LlmModel): Promise<Record<string, number>> {
  try {
    return JSON.parse(await fsp.readFile(path.join(modelDir(m), MANIFEST), 'utf8')) as Record<string, number>
  } catch {
    return {}
  }
}

async function isInstalled(m: LlmModel): Promise<boolean> {
  const sizes = await manifest(m)
  for (const f of llmFiles(m)) {
    const size = await fsp.stat(filePath(m, f.path)).then((s) => s.size, () => -1)
    if (size !== (sizes[path.basename(f.path)] ?? f.sizeBytes)) return false
  }
  return true
}

/** Build for this machine: Metal on Apple Silicon, Vulkan when a GPU is present, else CPU. */
async function runtimeKey(): Promise<string> {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  if (process.platform === 'darwin') return arch === 'arm64' ? 'darwin-arm64-metal' : 'darwin-x64-cpu'
  const profile = await hw()
  const gpu = profile?.gpus.some((g) => g.vendor === 'nvidia' || g.vendor === 'amd' || (g.vendor === 'intel' && (g.vramMb ?? 0) >= 2048))
  const key = `${process.platform}-${arch}-${gpu ? 'vulkan' : 'cpu'}`
  return RUNTIMES[key] ? key : `${process.platform}-${arch}-cpu`
}

const exists = (p: string) => fsp.stat(p).then(() => true, () => false)

async function findServer(dir: string): Promise<string | null> {
  const name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
  for (const entry of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, entry.name)
    if (entry.isFile() && entry.name === name) return p
    if (entry.isDirectory()) {
      const found = await findServer(p)
      if (found) return found
    }
  }
  return null
}

export async function llmStatus(): Promise<LlmStatus> {
  const key = await runtimeKey()
  const backend = RUNTIMES[key]?.backend ?? 'cpu'
  const profile = await hw()
  const m = await currentModel()
  const model = { id: m.id, name: m.alias, license: m.license.name, sizeBytes: llmSizeBytes(m), tier: m.tier, upstream: m.upstream, vision: !!m.mmproj }
  const options = await Promise.all(
    LLM_TIERS.map(async (tier) => {
      const o = LLM_MODELS[tier]
      return { tier, name: o.alias, sizeBytes: llmSizeBytes(o), vision: !!o.mmproj, fit: profile ? llmFit(o, profile) : { level: 'ok' as const }, installed: await isInstalled(o) }
    }),
  )
  const base = { model, choice, options, backend }
  if (downloading) return { state: 'downloading', ...base }
  const ready = options.find((o) => o.tier === m.tier)!.installed && !!(await findServer(runtimeDir(key)))
  if (!ready) return { state: lastError ? 'error' : 'missing', ...base, ...(lastError ? { error: lastError } : {}) }
  return { state: server?.modelId === m.id ? 'running' : 'ready', ...base }
}

/** Streams `url` to `dest`, hashing on the way; verifies size and SHA-256 when given. */
async function fetchVerified(url: string, dest: string, expect: { sha256?: string; size?: number }, signal: AbortSignal, onProgress: (p: number | null, received: number, total: number) => void) {
  const res = await fetch(url, { signal, redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}): ${url}`)
  const total = Number(res.headers.get('content-length')) || expect.size || 0
  const hash = createHash('sha256')
  let received = 0
  let lastReport = 0
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength
      hash.update(chunk)
      // One IPC message per chunk floods the renderer (a 1 GB model is ~70k chunks).
      const now = Date.now()
      if (now - lastReport >= 100 || received === total) {
        lastReport = now
        onProgress(total ? received / total : null, received, total)
      }
      controller.enqueue(chunk)
    },
  })
  await fsp.mkdir(path.dirname(dest), { recursive: true })
  const part = `${dest}.part`
  await pipeline(Readable.fromWeb(res.body.pipeThrough(counter) as never), createWriteStream(part))
  const digest = hash.digest('hex')
  if (expect.size && received !== expect.size) throw new Error(`Size mismatch for ${path.basename(dest)}: ${received} ≠ ${expect.size}`)
  if (expect.sha256 && digest !== expect.sha256.toLowerCase()) throw new Error(`Checksum mismatch for ${path.basename(dest)}`)
  await fsp.rename(part, dest)
}

type RemoteFile = { url: string; size: number; sha256?: string }

/** Developers can try a model before it is published (FORMAX_DEV_HF=1); packaged builds never use the Hub. */
const devHuggingFace = () => !app.isPackaged && process.env.FORMAX_DEV_HF === '1'

/**
 * Where each file of the model comes from: the ForMax CDN manifest ("<repo>/<file>" under the
 * model's cdnId), with its exact size and SHA-256. Throws when the model is not published.
 */
async function remoteFiles(m: LlmModel): Promise<Map<string, RemoteFile>> {
  const out = new Map<string, RemoteFile>()
  const manifest = await loadManifest()
  const entry = manifest?.models.find((e) => e.id === m.cdnId)
  for (const f of llmFiles(m)) {
    const file = entry?.files.find((e) => e.path === `${m.repo}/${f.path}`)
    if (file) out.set(f.path, { url: file.url, size: file.size, sha256: file.sha256 })
    else if (devHuggingFace()) out.set(f.path, { url: `https://huggingface.co/${m.repo}/resolve/main/${f.path}?download=true`, size: f.sizeBytes })
    else throw new Error(manifest ? `MODEL_NOT_PUBLISHED: ${m.cdnId}` : 'CDN_UNREACHABLE: the ForMax model server could not be reached')
  }
  return out
}

function extract(archive: string, dest: string): Promise<void> {
  // bsdtar (Windows 10+, macOS) and GNU tar read .tar.gz; bsdtar also reads .zip.
  // On Windows a GNU tar from Git can come first in PATH: it cannot read .zip and takes "C:\…" for a remote host.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  return new Promise((resolve, reject) => {
    const child = spawn(tar, ['-xf', archive, '-C', dest], { windowsHide: true })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`tar exited with code ${code}`))))
  })
}

/** Downloads whatever is missing (runtime, model files). Safe to call again: finished parts are kept. */
export async function ensureLlm(onProgress: (p: LlmProgress) => void): Promise<void> {
  if (downloading) throw new Error('A download is already running')
  const abort = new AbortController()
  downloading = abort
  lastError = undefined
  try {
    const key = await runtimeKey()
    const runtime = RUNTIMES[key]!
    const rdir = runtimeDir(key)
    if (!(await findServer(rdir))) {
      const archive = path.join(llmDir(), 'downloads', runtime.file)
      await fetchVerified(`${RELEASE}/${runtime.file}`, archive, { sha256: runtime.sha256 }, abort.signal, (p) => onProgress({ phase: 'runtime', progress: p }))
      await fsp.mkdir(rdir, { recursive: true })
      await extract(archive, rdir)
      await fsp.rm(archive, { force: true })
      if (!(await findServer(rdir))) throw new Error('llama-server not found in the runtime archive')
      await removeOldRuntimes()
    }
    const m = await currentModel()
    if (!(await isInstalled(m))) {
      onProgress({ phase: 'verify', progress: null })
      const remote = await remoteFiles(m)
      const files = llmFiles(m)
      const sizes: Record<string, number> = {}
      for (const f of files) sizes[path.basename(f.path)] = remote.get(f.path)!.size
      const total = Object.values(sizes).reduce((a, b) => a + b, 0)
      let done = 0
      for (const f of files) {
        const name = path.basename(f.path)
        const dest = filePath(m, f.path)
        const have = await fsp.stat(dest).then((st) => st.size, () => -1)
        if (have !== sizes[name]) {
          const from = remote.get(f.path)!
          await fetchVerified(
            from.url,
            dest,
            { sha256: from.sha256, size: sizes[name] },
            abort.signal,
            (_p, received) => onProgress({ phase: 'model', progress: total ? (done + received) / total : null, received: done + received, total }),
          )
        }
        done += sizes[name]!
      }
      await fsp.writeFile(path.join(modelDir(m), MANIFEST), JSON.stringify(sizes, null, 2))
      await fsp.rm(path.join(llmDir(), 'models', LEGACY_MODEL_FILE), { force: true })
    }
  } catch (err) {
    lastError = abort.signal.aborted ? undefined : (err as Error).message
    throw err
  } finally {
    downloading = null
  }
}

/** Keeps only the pinned runtime build (older builds cannot load the new models anyway). */
async function removeOldRuntimes(): Promise<void> {
  const dir = path.join(llmDir(), 'runtime')
  for (const entry of await fsp.readdir(dir).catch(() => [] as string[])) {
    if (!entry.startsWith(`${RUNTIME_VERSION}-`)) await fsp.rm(path.join(dir, entry), { recursive: true, force: true }).catch(() => undefined)
  }
}

export function cancelLlmDownload(): void {
  downloading?.abort()
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

/** Starts llama-server once (localhost only) and waits until it answers /health. */
async function ensureServer(): Promise<number> {
  if (server) return server.port
  if (starting) return starting
  starting = (async () => {
    const key = await runtimeKey()
    const bin = await findServer(runtimeDir(key))
    const m = await currentModel()
    if (!bin || !(await isInstalled(m))) throw new Error('LLM_NOT_INSTALLED')
    const port = await freePort()
    const threads = Math.max(2, Math.min(8, (await import('node:os')).cpus().length - 1))
    const args = ['-m', filePath(m, m.weights[0]!.path), '--host', '127.0.0.1', '--port', String(port), '--jinja', '-c', String(m.contextTokens), '-t', String(threads), '--no-webui']
    if (m.mmproj) args.push('--mmproj', filePath(m, m.mmproj.path))
    // The assistant answers short tool-driven turns: thinking would cost minutes for no gain.
    args.push('--reasoning-budget', '0', '--chat-template-kwargs', '{"enable_thinking":false}')
    if (RUNTIMES[key]!.backend !== 'cpu') {
      args.push('-ngl', '99')
      // MoE: attention and shared layers in VRAM, the (large, sparsely used) experts in RAM.
      if (m.moe && RUNTIMES[key]!.backend === 'vulkan') args.push('--cpu-moe')
    }
    await fsp.mkdir(path.join(aiRoot(), 'logs'), { recursive: true })
    const logFile = createWriteStream(path.join(aiRoot(), 'logs', 'llm-server.log'), { flags: 'w' })
    const child = spawn(bin, args, { cwd: path.dirname(bin), windowsHide: true })
    child.stdout?.pipe(logFile)
    child.stderr?.pipe(logFile)
    child.on('exit', () => {
      if (server?.child === child) server = null
    })
    // A 34 GB model takes a while to map from disk the first time.
    const deadline = Date.now() + (m.moe ? 300_000 : 90_000)
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`llama-server exited (${child.exitCode}); see logs/llm-server.log`)
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`)
        if (res.ok) {
          server = { child, port, modelId: m.id }
          return port
        }
      } catch {
        // not listening yet
      }
      await new Promise((r) => setTimeout(r, 400))
    }
    child.kill()
    throw new Error('llama-server did not start in time')
  })()
  try {
    return await starting
  } finally {
    starting = null
  }
}

/** One chat completion (tool calls included); the renderer runs the tools and loops. */
export async function llmChat(req: LlmChatRequest, signal?: AbortSignal): Promise<LlmChatResponse> {
  const port = await ensureServer()
  const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal,
    body: JSON.stringify({
      messages: req.messages,
      ...(req.tools?.length ? { tools: req.tools, tool_choice: 'auto' } : {}),
      max_tokens: req.maxTokens ?? 768,
      temperature: req.temperature ?? 0.2,
      chat_template_kwargs: { enable_thinking: false },
    }),
  })
  if (!res.ok) throw new Error(`LLM error ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const data = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: LlmChatResponse['toolCalls'] }; finish_reason?: string }[] }
  const choice = data.choices?.[0]
  return { content: choice?.message?.content ?? null, toolCalls: choice?.message?.tool_calls ?? [], finishReason: choice?.finish_reason ?? null }
}

export function stopLlm(): void {
  server?.child.kill()
  server = null
}

export async function removeLlm(): Promise<void> {
  stopLlm()
  await fsp.rm(llmDir(), { recursive: true, force: true })
}

app.on('before-quit', stopLlm)
