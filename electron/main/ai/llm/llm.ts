/**
 * Local language model for the assistant: llama.cpp's llama-server (MIT) plus a small GGUF model
 * (Qwen2.5-1.5B-Instruct, Apache 2.0). Downloaded on demand into userData/ai/llm, verified
 * (pinned SHA-256 for the runtime; size + the Hugging Face SHA-256 for the model), and run on
 * 127.0.0.1 only. Works on any machine: CPU everywhere, Metal on Apple, Vulkan on GPUs.
 */
import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, promises as fsp } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { LlmChatRequest, LlmChatResponse, LlmProgress, LlmStatus } from '../../../../shared/types/llm'
import { detectHardware } from '../../system/hardware'
import { aiRoot } from '../runtime/installer'

const RUNTIME_VERSION = 'b11669'
const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${RUNTIME_VERSION}`

/** llama.cpp builds (SHA-256 from the GitHub release API, checked on download). */
const RUNTIMES: Record<string, { file: string; sha256: string; backend: LlmStatus['backend'] }> = {
  'win32-x64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-win-cpu-x64.zip`, sha256: '37b3efcf962847ca869745fd4ccf7f5e7e8dacfeff9fa3523b4ca8cdc66d632b', backend: 'cpu' },
  'win32-x64-vulkan': { file: `llama-${RUNTIME_VERSION}-bin-win-vulkan-x64.zip`, sha256: '2c07574e7bde71321cb785282b20cc821e951132149eeceeea32ddebdbf0598e', backend: 'vulkan' },
  'win32-arm64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-win-cpu-arm64.zip`, sha256: '9cff39ffed17edcd03a7d876073f74d7b48cd43a1e5eafdd59ee094185ad871b', backend: 'cpu' },
  'darwin-arm64-metal': { file: `llama-${RUNTIME_VERSION}-bin-macos-arm64.tar.gz`, sha256: 'dbed55493d72bc1ba2babc8770d669c2289b5bc4ee9fb2a4dfc158d45b7d13fd', backend: 'metal' },
  'darwin-x64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-macos-x64.tar.gz`, sha256: 'cab28238d78158109b48deb27b05d50e0dcef56275d2e76da9ca8281526c7532', backend: 'cpu' },
  'linux-x64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-ubuntu-x64.tar.gz`, sha256: 'cf07c1c112d709bd67e522017471de57ed0ec8bea031d732c5422351c07f65ac', backend: 'cpu' },
  'linux-x64-vulkan': { file: `llama-${RUNTIME_VERSION}-bin-ubuntu-vulkan-x64.tar.gz`, sha256: 'e8709e5ba6c1b093dea7f3de57f4aba842f9a188fba6b465782d65d6fcfa4d9f', backend: 'vulkan' },
  'linux-arm64-cpu': { file: `llama-${RUNTIME_VERSION}-bin-ubuntu-arm64.tar.gz`, sha256: '9ac6fda2058d35677608a06f751a50122ddfa4ce0ddb7f084466b8e79b6d4a99', backend: 'cpu' },
}

const MODEL = {
  id: 'qwen2.5-1.5b-instruct-q4_k_m',
  name: 'Qwen2.5 1.5B Instruct',
  license: 'Apache-2.0',
  repo: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
  file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
  sizeBytes: 1117320736,
}

const llmDir = () => path.join(aiRoot(), 'llm')
const runtimeDir = (key: string) => path.join(llmDir(), 'runtime', `${RUNTIME_VERSION}-${key}`)
const modelPath = () => path.join(llmDir(), 'models', MODEL.file)

let server: { child: ChildProcess; port: number } | null = null
let starting: Promise<number> | null = null
let downloading: AbortController | null = null
let lastError: string | undefined

/** Build for this machine: Metal on Apple Silicon, Vulkan when a GPU is present, else CPU. */
async function runtimeKey(): Promise<string> {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  if (process.platform === 'darwin') return arch === 'arm64' ? 'darwin-arm64-metal' : 'darwin-x64-cpu'
  const hw = await detectHardware().catch(() => null)
  const gpu = hw?.gpus.some((g) => g.vendor === 'nvidia' || g.vendor === 'amd' || (g.vendor === 'intel' && (g.vramMb ?? 0) >= 2048))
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
  const model = { id: MODEL.id, name: MODEL.name, license: MODEL.license, sizeBytes: MODEL.sizeBytes }
  if (downloading) return { state: 'downloading', model, backend }
  const size = await fsp.stat(modelPath()).then((s) => s.size, () => -1)
  const ready = size === MODEL.sizeBytes && !!(await findServer(runtimeDir(key)))
  if (!ready) return { state: lastError ? 'error' : 'missing', model, backend, ...(lastError ? { error: lastError } : {}) }
  return { state: server ? 'running' : 'ready', model, backend }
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

/** SHA-256 the Hugging Face Hub publishes for the model file (null when the API is unreachable). */
async function modelSha256(signal: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`https://huggingface.co/api/models/${MODEL.repo}/tree/main`, { signal })
    if (!res.ok) return null
    const files = (await res.json()) as { path: string; size?: number; lfs?: { oid?: string } }[]
    return files.find((f) => f.path === MODEL.file)?.lfs?.oid ?? null
  } catch {
    return null
  }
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

/** Downloads whatever is missing (runtime, model). Safe to call again: finished parts are kept. */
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
    }
    const size = await fsp.stat(modelPath()).then((s) => s.size, () => -1)
    if (size !== MODEL.sizeBytes) {
      onProgress({ phase: 'verify', progress: null })
      const sha256 = (await modelSha256(abort.signal)) ?? undefined
      await fetchVerified(
        `https://huggingface.co/${MODEL.repo}/resolve/main/${MODEL.file}?download=true`,
        modelPath(),
        { sha256, size: MODEL.sizeBytes },
        abort.signal,
        (p, received, total) => onProgress({ phase: 'model', progress: p, received, total }),
      )
    }
  } catch (err) {
    lastError = abort.signal.aborted ? undefined : (err as Error).message
    throw err
  } finally {
    downloading = null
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
    if (!bin || !(await exists(modelPath()))) throw new Error('LLM_NOT_INSTALLED')
    const port = await freePort()
    const threads = Math.max(2, Math.min(8, (await import('node:os')).cpus().length - 1))
    const args = ['-m', modelPath(), '--host', '127.0.0.1', '--port', String(port), '--jinja', '-c', '8192', '-t', String(threads), '--no-webui']
    if (RUNTIMES[key]!.backend !== 'cpu') args.push('-ngl', '99')
    await fsp.mkdir(path.join(aiRoot(), 'logs'), { recursive: true })
    const logFile = createWriteStream(path.join(aiRoot(), 'logs', 'llm-server.log'), { flags: 'w' })
    const child = spawn(bin, args, { cwd: path.dirname(bin), windowsHide: true })
    child.stdout?.pipe(logFile)
    child.stderr?.pipe(logFile)
    child.on('exit', () => {
      if (server?.child === child) server = null
    })
    const deadline = Date.now() + 90_000
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`llama-server exited (${child.exitCode}); see logs/llm-server.log`)
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`)
        if (res.ok) {
          server = { child, port }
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
