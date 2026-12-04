import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { PluginHost, type PluginBridge, type PluginMesh, type WorkerLike } from '@/plugins/host'
import { validMesh } from '@/plugins/protocol'
import { pluginManifestSchema } from '@shared/types/plugin'

/**
 * A "worker" that runs the plugin source in a node:vm context with the worker globals the
 * bootstrap needs. Messages are delivered asynchronously, like real workers.
 */
function vmWorker(source: string): WorkerLike {
  const w: WorkerLike = { postMessage: () => {}, terminate: () => {}, onmessage: null, onerror: null }
  let alive = true
  const self: Record<string, unknown> = {
    postMessage: (data: unknown) => queueMicrotask(() => alive && w.onmessage?.({ data } as MessageEvent)),
    fetch: () => 'network',
  }
  self.self = self
  const ctx = vm.createContext(self)
  w.postMessage = (data) => queueMicrotask(() => alive && (self.onmessage as ((e: { data: unknown }) => void) | undefined)?.({ data: structuredClone(data) }))
  w.terminate = () => {
    alive = false
  }
  vm.runInContext(source, ctx)
  return w
}

/** Message of the error a promise rejects with ('' if it resolves). */
async function failure(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return ''
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

const tick = () => new Promise((r) => setTimeout(r, 5))

function fakeBridge(meshes: Record<string, PluginMesh>) {
  const log: string[] = []
  const bridge: PluginBridge = {
    selection: () => Object.keys(meshes),
    getMesh: (id) => meshes[id] ?? null,
    replaceMesh: (id, mesh) => {
      meshes[id] = mesh
      log.push(`replace:${id}`)
      return true
    },
    addMesh: (name) => (log.push(`add:${name}`), 'new'),
    toast: (message, level) => log.push(`toast:${level}:${message}`),
    beginRun: (label) => log.push(`begin:${label}`),
    endRun: () => log.push('end'),
  }
  return { bridge, log }
}

const cube = (): PluginMesh => ({
  positions: new Float32Array([2, 2, 2, 4, 2, 2, 4, 4, 2, 2, 4, 4]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
})

const manifest = (over: Record<string, unknown> = {}) =>
  pluginManifestSchema.parse({ id: 'test.plugin', name: 'Test', version: '1.0.0', main: 'main.js', permissions: ['scene:read', 'scene:write'], contributes: { commands: [{ id: 'go', title: 'Go' }] }, ...over })

describe('plugin host', () => {
  it('runs the bundled example plugin end to end (center + flip) as one run each', async () => {
    const dir = path.join(process.env.REPO ?? process.cwd(), 'resources/plugins/formax.mesh-tools')
    const m = pluginManifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'plugin.json'), 'utf8')))
    const meshes = { a: cube() }
    const { bridge, log } = fakeBridge(meshes)
    const host = new PluginHost(m, readFileSync(path.join(dir, 'main.js'), 'utf8'), bridge, vmWorker)
    await tick()
    expect([...host.commands].sort()).toEqual(['center', 'flip', 'stats'])

    await host.run('center', 'Center')
    expect(Array.from(meshes.a.positions.slice(0, 3))).toEqual([-1, -1, -1])
    await host.run('flip', 'Flip')
    expect(Array.from(meshes.a.indices)).toEqual([0, 2, 1, 0, 3, 2])
    await host.run('stats', 'Stats')
    expect(log).toEqual(['begin:Center', 'replace:a', 'end', 'begin:Flip', 'replace:a', 'end', 'begin:Stats', 'toast:info:1 mesh(es) · 4 vertices · 2 triangles', 'end'])
  })

  it('refuses calls the manifest has no permission for', async () => {
    const { bridge, log } = fakeBridge({ a: cube() })
    const code = `formax.commands.register('go', async () => { await formax.scene.replaceMesh('a', { positions: new Float32Array(3), indices: new Uint32Array(0) }) })`
    const host = new PluginHost(manifest({ permissions: ['scene:read'] }), code, bridge, vmWorker)
    await tick()
    expect(await failure(host.run('go', 'Go'))).toMatch(/scene:write/)
    expect(log).toEqual(['begin:Go', 'end'])
  })

  it('has no network and only registers declared commands', async () => {
    const { bridge, log } = fakeBridge({})
    const code = `
      formax.commands.register('undeclared', () => {})
      formax.commands.register('go', async () => { await formax.ui.toast(typeof fetch + ' ' + typeof self.fetch) })`
    const host = new PluginHost(manifest(), code, bridge, vmWorker)
    await tick()
    expect([...host.commands]).toEqual(['go'])
    await host.run('go', 'Go')
    expect(log).toContain('toast:info:undefined undefined')
  })

  it('rejects malformed meshes and stops a plugin whose script throws', async () => {
    const { bridge } = fakeBridge({ a: cube() })
    const bad = `formax.commands.register('go', async () => { await formax.scene.addMesh('x', { positions: new Float32Array([0, 0, 0]), indices: new Uint32Array([0, 1, 2]) }) })`
    const host = new PluginHost(manifest(), bad, bridge, vmWorker)
    await tick()
    expect(await failure(host.run('go', 'Go'))).toMatch(/invalid mesh/)

    const broken = new PluginHost(manifest(), `throw new Error('boom')`, bridge, vmWorker)
    await tick()
    expect(broken.error).toBe('boom')
    expect(await failure(broken.run('go', 'Go'))).toMatch('boom')
  })

  it('validMesh checks types, finiteness and index range', () => {
    expect(validMesh(cube())).not.toBeNull()
    expect(validMesh({ positions: [0, 0, 0], indices: new Uint32Array(0) })).toBeNull()
    expect(validMesh({ positions: new Float32Array([0, NaN, 0]), indices: new Uint32Array(0) })).toBeNull()
    expect(validMesh({ positions: new Float32Array(9), indices: new Uint32Array([0, 1, 3]) })).toBeNull()
  })
})

describe('plugin manifest', () => {
  it('keeps the script inside the plugin folder and checks ids and versions', () => {
    const base = { id: 'a.b', name: 'X', version: '1.0.0', main: 'main.js' }
    expect(pluginManifestSchema.safeParse(base).success).toBe(true)
    expect(pluginManifestSchema.safeParse({ ...base, main: '../evil.js' }).success).toBe(false)
    expect(pluginManifestSchema.safeParse({ ...base, main: '/abs.js' }).success).toBe(false)
    expect(pluginManifestSchema.safeParse({ ...base, id: 'Bad Id' }).success).toBe(false)
    expect(pluginManifestSchema.safeParse({ ...base, version: 'v1' }).success).toBe(false)
    expect(pluginManifestSchema.safeParse({ ...base, permissions: ['fs:write'] }).success).toBe(false)
  })
})
