import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, promises as fsp } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import type { ManagedModelId } from '../../../../shared/types/ai-models'
import { aiRoot, isInstalled, pythonOf, srcDir, weightsDir } from './installer'
import { RECIPES } from './models'

/**
 * Starts managed model engines on demand (hidden child processes on a free local port),
 * reuses them while the app runs and stops them on quit.
 */
const engines = new Map<ManagedModelId, { child: ChildProcess; url: string; ready: Promise<string> }>()
/** First start loads weights into GPU memory; allow a generous timeout. */
const READY_TIMEOUT_MS = 15 * 60 * 1000

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo
      srv.close(() => resolve(port))
    })
  })
}

async function waitReady(url: string, probe: string, child: ChildProcess): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < READY_TIMEOUT_MS) {
    if (child.exitCode !== null) throw new Error(`AI engine exited (code ${child.exitCode}). See logs in ${path.join(aiRoot(), 'logs')}`)
    try {
      const res = await fetch(`${url}${probe}`, { signal: AbortSignal.timeout(2000) })
      if (res.status < 500) return
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 1500))
  }
  throw new Error('AI engine did not start in time')
}

export const isRunning = (id: ManagedModelId) => engines.has(id)

/** Returns the base URL of a running engine, starting it if needed. */
export async function ensureEngine(id: ManagedModelId): Promise<string> {
  const existing = engines.get(id)
  if (existing && existing.child.exitCode === null) return existing.ready
  if (!(await isInstalled(id))) throw new Error('MODEL_NOT_INSTALLED')

  const recipe = RECIPES[id]
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const { script, args, env } = recipe.start(port, weightsDir())
  await fsp.mkdir(path.join(aiRoot(), 'logs'), { recursive: true })
  const log = createWriteStream(path.join(aiRoot(), 'logs', `${id}.log`), { flags: 'a' })
  log.write(`\n--- ${new Date().toISOString()} start ${script} on ${url}\n`)

  const child = spawn(pythonOf(id), [script, ...args], {
    cwd: srcDir(id),
    env: { ...process.env, ...env, PYTHONUNBUFFERED: '1', HF_HUB_DISABLE_TELEMETRY: '1' },
    windowsHide: true,
  })
  child.stdout?.pipe(log)
  child.stderr?.pipe(log)
  const probe = recipe.info.provider === 'hunyuan3d' ? '/status/formax-healthcheck' : '/'
  const ready = waitReady(url, probe, child).then(() => url)
  engines.set(id, { child, url, ready })
  child.on('exit', () => {
    if (engines.get(id)?.child === child) engines.delete(id)
    log.end()
  })
  ready.catch(() => {
    child.kill()
    engines.delete(id)
  })
  return ready
}

export function stopEngine(id: ManagedModelId): void {
  engines.get(id)?.child.kill()
  engines.delete(id)
}

export function stopAllEngines(): void {
  for (const id of [...engines.keys()]) stopEngine(id)
}

app.on('before-quit', stopAllEngines)
