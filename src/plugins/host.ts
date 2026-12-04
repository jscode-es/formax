/**
 * Runs one plugin (B17.1): its script in a dedicated worker after the bootstrap, and the app side
 * of the protocol. What the plugin may do is decided here from its declared permissions; the
 * scene operations themselves come from `bridge` (so this file stays testable without the app).
 */
import type { PluginManifest, PluginPermission } from '@shared/types/plugin'
import { validMesh, WORKER_BOOTSTRAP, type PluginMesh, type PluginMethod, type PluginRequest, type PluginResponse } from './protocol'

export interface PluginBridge {
  selection(): string[]
  getMesh(nodeId: string): PluginMesh | null
  replaceMesh(nodeId: string, mesh: PluginMesh): boolean
  addMesh(name: string, mesh: PluginMesh): string
  toast(message: string, level: 'info' | 'success' | 'error'): void
  /** Start/end of a command run: the app groups its edits into one undo step. */
  beginRun(label: string): void
  endRun(): void
}

/** Something that behaves like a Worker (a real one, or a fake in tests). */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void
  terminate(): void
  onmessage: ((e: MessageEvent) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
}

const NEEDS: Record<PluginMethod, PluginPermission | null> = {
  'scene.selection': 'scene:read',
  'scene.getMesh': 'scene:read',
  'scene.replaceMesh': 'scene:write',
  'scene.addMesh': 'scene:write',
  'ui.toast': null,
}

/** Longest a command may run before the plugin is stopped. */
const RUN_TIMEOUT_MS = 60_000

export class PluginHost {
  readonly manifest: PluginManifest
  /** Commands the plugin registered (ids inside the plugin). */
  readonly commands = new Set<string>()
  private readonly worker: WorkerLike
  private readonly bridge: PluginBridge
  private runs = new Map<number, { resolve: () => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  private runSeq = 0
  private onCommandsChanged: () => void
  private dead: string | null = null

  constructor(manifest: PluginManifest, code: string, bridge: PluginBridge, createWorker: (source: string) => WorkerLike, onCommandsChanged: () => void = () => {}) {
    this.manifest = manifest
    this.bridge = bridge
    this.onCommandsChanged = onCommandsChanged
    // The plugin's top level runs inside an async function: `await` works, globals stay local.
    this.worker = createWorker(`${WORKER_BOOTSTRAP}\n;(async () => {\n${code}\n})().catch((e) => postMessage({ type: 'done', run: 0, error: String((e && e.message) || e) }));\n`)
    this.worker.onmessage = (e) => this.onMessage(e.data as PluginRequest)
    this.worker.onerror = (e) => this.fail(e.message || 'worker error')
  }

  get error(): string | null {
    return this.dead
  }

  private allowed(method: PluginMethod): boolean {
    const need = NEEDS[method]
    return !need || this.manifest.permissions.includes(need)
  }

  private reply(id: number, value?: unknown, error?: string, transfer: Transferable[] = []): void {
    const msg: PluginResponse = { type: 'result', id, ...(error ? { error } : { value }) }
    this.worker.postMessage(msg, transfer)
  }

  private onMessage(m: PluginRequest): void {
    if (this.dead) return
    if (m.type === 'register') {
      // Only commands the manifest declares can be registered (they are what the UI lists).
      if (this.manifest.contributes.commands.some((c) => c.id === m.command)) {
        this.commands.add(m.command)
        this.onCommandsChanged()
      }
      return
    }
    if (m.type === 'done') {
      if (m.run === 0 && m.error) return this.fail(m.error) // the script itself threw
      const run = this.runs.get(m.run)
      if (!run) return
      clearTimeout(run.timer)
      this.runs.delete(m.run)
      if (m.error) run.reject(new Error(m.error))
      else run.resolve()
      return
    }
    if (m.type !== 'call') return
    if (!this.allowed(m.method)) return this.reply(m.id, undefined, `permission "${NEEDS[m.method]}" not declared`)
    try {
      const p = (m.params ?? {}) as Record<string, unknown>
      switch (m.method) {
        case 'scene.selection':
          return this.reply(m.id, this.bridge.selection())
        case 'scene.getMesh': {
          const mesh = this.bridge.getMesh(String(p.nodeId))
          if (!mesh) return this.reply(m.id, null)
          const copy = { positions: mesh.positions.slice(), indices: mesh.indices.slice() }
          return this.reply(m.id, copy, undefined, [copy.positions.buffer, copy.indices.buffer])
        }
        case 'scene.replaceMesh': {
          const mesh = validMesh(p.mesh)
          if (!mesh) return this.reply(m.id, undefined, 'invalid mesh (Float32Array positions, Uint32Array indices in range)')
          return this.reply(m.id, this.bridge.replaceMesh(String(p.nodeId), mesh))
        }
        case 'scene.addMesh': {
          const mesh = validMesh(p.mesh)
          if (!mesh) return this.reply(m.id, undefined, 'invalid mesh (Float32Array positions, Uint32Array indices in range)')
          return this.reply(m.id, this.bridge.addMesh(String(p.name ?? this.manifest.id).slice(0, 80), mesh))
        }
        case 'ui.toast': {
          const level = p.level === 'success' || p.level === 'error' ? p.level : 'info'
          this.bridge.toast(String(p.message ?? '').slice(0, 300), level)
          return this.reply(m.id, true)
        }
      }
    } catch (err) {
      this.reply(m.id, undefined, err instanceof Error ? err.message : String(err))
    }
  }

  /** Runs one of the plugin's commands; its scene edits become one undo step. */
  run(command: string, label: string): Promise<void> {
    if (this.dead) return Promise.reject(new Error(this.dead))
    if (!this.commands.has(command)) return Promise.reject(new Error(`unknown command ${command}`))
    const id = ++this.runSeq
    this.bridge.beginRun(label)
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.runs.delete(id)
        this.fail('the command took too long and the plugin was stopped')
        reject(new Error('timeout'))
      }, RUN_TIMEOUT_MS)
      this.runs.set(id, { resolve, reject, timer })
      const msg: PluginResponse = { type: 'run', run: id, command }
      this.worker.postMessage(msg)
    }).finally(() => this.bridge.endRun())
  }

  private fail(error: string): void {
    if (this.dead) return
    this.dead = error
    for (const r of this.runs.values()) {
      clearTimeout(r.timer)
      r.reject(new Error(error))
    }
    this.runs.clear()
    this.worker.terminate()
    this.onCommandsChanged()
  }

  dispose(): void {
    this.fail('stopped')
  }
}
