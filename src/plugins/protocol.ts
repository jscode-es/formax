/**
 * Plugin runtime protocol (B17.1). A plugin's script runs in its own Web Worker with a small
 * `formax` API; every call is a message to the app, which checks the plugin's permissions and
 * validates the data before touching the document.
 */

/** Plugin → app. */
export type PluginRequest =
  | { type: 'register'; command: string }
  | { type: 'call'; id: number; method: PluginMethod; params?: unknown }
  | { type: 'done'; run: number; error?: string }

/** App → plugin. */
export type PluginResponse = { type: 'result'; id: number; value?: unknown; error?: string } | { type: 'run'; run: number; command: string }

export type PluginMethod = 'scene.selection' | 'scene.getMesh' | 'scene.replaceMesh' | 'scene.addMesh' | 'ui.toast'

/**
 * A mesh as plugins see it (local space of its node). Normals, UVs and colours are optional:
 * what a plugin leaves out of replaceMesh is kept from the mesh it replaces when the vertex count
 * is the same (see mesh-merge.ts), and normals are computed when missing.
 */
export interface PluginMesh {
  positions: Float32Array
  indices: Uint32Array
  normals?: Float32Array
  uvs?: Float32Array
  /** Linear RGB per vertex, 0–1. */
  colors?: Float32Array
}

/**
 * Code that runs before the plugin's own script in its worker: builds the `formax` API and
 * removes network access (plugins work on the scene, not on the internet).
 */
export const WORKER_BOOTSTRAP = `
'use strict';
for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts']) {
  try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }) } catch (e) {}
}
const __pending = new Map();
const __handlers = new Map();
let __seq = 0;
const __call = (method, params) => new Promise((resolve, reject) => {
  const id = ++__seq;
  __pending.set(id, { resolve, reject });
  postMessage({ type: 'call', id, method, params });
});
self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'result') {
    const p = __pending.get(m.id);
    if (!p) return;
    __pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.value);
  } else if (m.type === 'run') {
    const fn = __handlers.get(m.command);
    try {
      if (!fn) throw new Error('unknown command ' + m.command);
      await fn();
      postMessage({ type: 'done', run: m.run });
    } catch (err) {
      postMessage({ type: 'done', run: m.run, error: String((err && err.message) || err) });
    }
  }
};
const formax = Object.freeze({
  commands: Object.freeze({
    register(id, fn) {
      if (typeof fn !== 'function') throw new Error('handler must be a function');
      __handlers.set(String(id), fn);
      postMessage({ type: 'register', command: String(id) });
    },
  }),
  scene: Object.freeze({
    selection: () => __call('scene.selection'),
    getMesh: (nodeId) => __call('scene.getMesh', { nodeId }),
    replaceMesh: (nodeId, mesh) => __call('scene.replaceMesh', { nodeId, mesh }),
    addMesh: (name, mesh) => __call('scene.addMesh', { name, mesh }),
  }),
  ui: Object.freeze({
    toast: (message, level) => __call('ui.toast', { message: String(message), level }),
  }),
});
self.formax = formax;
`

/** Mesh from a plugin, checked: positions in threes, finite, indices in range, sizes bounded. */
export function validMesh(value: unknown, maxVertices = 5_000_000): PluginMesh | null {
  const m = value as { positions?: unknown; indices?: unknown } | null
  if (!m || !(m.positions instanceof Float32Array) || !(m.indices instanceof Uint32Array)) return null
  const { positions, indices } = m
  if (positions.length % 3 || indices.length % 3 || positions.length / 3 > maxVertices || indices.length / 3 > maxVertices * 2) return null
  for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i]!)) return null
  const n = positions.length / 3
  for (let i = 0; i < indices.length; i++) if (indices[i]! >= n) return null
  const out: PluginMesh = { positions, indices }
  const attrs = m as { normals?: unknown; uvs?: unknown; colors?: unknown }
  // Optional attributes: Float32Array of the right length and finite, or the whole mesh is refused.
  for (const [key, per] of [['normals', 3], ['uvs', 2], ['colors', 3]] as const) {
    const v = attrs[key]
    if (v === undefined || v === null) continue
    if (!(v instanceof Float32Array) || v.length !== n * per) return null
    for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i]!)) return null
    out[key] = v
  }
  return out
}
