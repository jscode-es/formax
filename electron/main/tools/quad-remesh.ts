import { app, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { QuadRemeshStatus } from '../../../shared/types/quad-remesh'
import { download, extract } from '../ai/runtime/installer'

/**
 * Automatic quad remeshing (B10.2) with Instant Meshes (Jakob et al., BSD-3 with an enhancements
 * clause), a managed native tool: downloaded on demand (optional, never needed to run the app)
 * into userData/tools/instant-meshes and run in batch mode (`-o`: no window). The renderer sends
 * an OBJ and gets an OBJ back; nothing else touches the network.
 */
const URLS: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'https://instant-meshes.s3.eu-central-1.amazonaws.com/Release/instant-meshes-windows.zip',
  darwin: 'https://instant-meshes.s3.eu-central-1.amazonaws.com/instant-meshes-macos.zip',
  linux: 'https://instant-meshes.s3.eu-central-1.amazonaws.com/instant-meshes-linux.zip',
}

const root = () => path.join(app.getPath('userData'), 'tools', 'instant-meshes')
let installing: AbortController | null = null
let lastError: string | null = null

/** The executable inside the extracted archive (names differ per platform and build). */
async function findBinary(dir: string): Promise<string | null> {
  const walk = async (d: string, depth: number): Promise<string | null> => {
    let entries
    try {
      entries = await fsp.readdir(d, { withFileTypes: true })
    } catch {
      return null
    }
    for (const e of entries) {
      const p = path.join(d, e.name)
      if (e.isFile() && /instant.?meshes(\.exe)?$/i.test(e.name) && (process.platform !== 'darwin' || d.endsWith(path.join('Contents', 'MacOS')))) return p
    }
    if (depth > 4) return null
    for (const e of entries) if (e.isDirectory()) {
      const hit = await walk(path.join(d, e.name), depth + 1)
      if (hit) return hit
    }
    return null
  }
  return walk(dir, 0)
}

export async function quadRemeshStatus(): Promise<QuadRemeshStatus> {
  if (!URLS[process.platform] || process.arch !== 'x64') {
    // Prebuilt binaries are Intel 64-bit (Apple Silicon runs them through Rosetta).
    if (!(process.platform === 'darwin' && process.arch === 'arm64')) return { state: 'unsupported' }
  }
  if (installing) return { state: 'installing' }
  const bin = await findBinary(root())
  if (bin) return { state: 'ready' }
  return { state: lastError ? 'error' : 'missing', ...(lastError ? { error: lastError } : {}) }
}

async function unzipFallback(archive: string, dest: string): Promise<void> {
  // GNU tar (Linux) cannot read .zip: try unzip, then Python's zipfile.
  for (const [cmd, args] of [
    ['unzip', ['-o', archive, '-d', dest]],
    ['python3', ['-m', 'zipfile', '-e', archive, dest]],
  ] as const) {
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn(cmd, [...args], { windowsHide: true })
      child.on('error', () => resolve(false))
      child.on('close', (code) => resolve(code === 0))
    })
    if (ok) return
  }
  throw new Error('could not extract the archive (install unzip)')
}

export async function installQuadRemesher(onProgress: (p: number | null) => void): Promise<QuadRemeshStatus> {
  const url = URLS[process.platform]
  if (!url) return { state: 'unsupported' }
  if (installing) return { state: 'installing' }
  installing = new AbortController()
  lastError = null
  const dir = root()
  const zip = path.join(dir, 'download.zip')
  try {
    await fsp.rm(dir, { recursive: true, force: true })
    await download(url, zip, installing.signal, onProgress)
    try {
      await extract(zip, dir)
    } catch {
      await unzipFallback(zip, dir)
    }
    await fsp.rm(zip, { force: true })
    const bin = await findBinary(dir)
    if (!bin) throw new Error('the archive has no Instant Meshes executable')
    if (process.platform !== 'win32') await fsp.chmod(bin, 0o755)
    return { state: 'ready' }
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err)
    return { state: 'error', error: lastError }
  } finally {
    installing = null
  }
}

const runSchema = z.object({
  obj: z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength < 1024 * 1024 * 1024, 'mesh size'),
  faces: z.number().int().min(16).max(2_000_000),
  pureQuads: z.boolean(),
  creaseDeg: z.number().min(0).max(180),
  smooth: z.number().int().min(0).max(10),
  boundaries: z.boolean(),
})

/** Runs Instant Meshes on an OBJ; resolves with the remeshed OBJ. */
export async function runQuadRemesh(raw: unknown): Promise<Uint8Array> {
  const opts = runSchema.parse(raw)
  const bin = await findBinary(root())
  if (!bin) throw new Error('Instant Meshes is not installed')
  const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'formax-quads-'))
  const input = path.join(work, 'in.obj')
  const output = path.join(work, 'out.obj')
  try {
    await fsp.writeFile(input, opts.obj)
    const args = ['-o', output, '-f', String(opts.faces), '-d', '-S', String(opts.smooth), '-t', String(Math.max(1, os.cpus().length - 1))]
    if (!opts.pureQuads) args.push('-D')
    if (opts.creaseDeg > 0) args.push('-c', String(opts.creaseDeg))
    if (opts.boundaries) args.push('-b')
    args.push(input)
    await new Promise<void>((resolve, reject) => {
      const child = spawn(bin, args, { cwd: path.dirname(bin), windowsHide: true })
      let tail = ''
      const keep = (d: Buffer) => (tail = (tail + d.toString()).slice(-2000))
      child.stdout.on('data', keep)
      child.stderr.on('data', keep)
      const timer = setTimeout(() => child.kill(), 10 * 60_000)
      child.on('error', reject)
      child.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`Instant Meshes failed (${code}): ${tail.trim().split('\n').pop() ?? ''}`))
      })
    })
    return new Uint8Array(await fsp.readFile(output))
  } finally {
    await fsp.rm(work, { recursive: true, force: true })
  }
}

export function registerQuadRemeshHandlers(): void {
  ipcMain.handle(IpcChannels.quadRemeshStatus, () => quadRemeshStatus())
  ipcMain.handle(IpcChannels.quadRemeshInstall, (event) => installQuadRemesher((p) => !event.sender.isDestroyed() && event.sender.send(IpcChannels.quadRemeshProgress, p)))
  ipcMain.on(IpcChannels.quadRemeshCancel, () => installing?.abort())
  ipcMain.handle(IpcChannels.quadRemeshRun, (_e, raw: unknown) => runQuadRemesh(raw))
}
