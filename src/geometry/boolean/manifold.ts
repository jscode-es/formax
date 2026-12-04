/**
 * Robust booleans with Manifold (B10.7, Apache-2.0, WebAssembly): exact, watertight results for
 * closed meshes, used by the compute worker. Inputs are welded by position first (most meshes
 * split vertices at UV or normal seams); a mesh that is still not closed is reported so the
 * caller can fall back to the BSP engine (three-bvh-csg), which accepts open meshes.
 */
import type { MeshData } from '../mesh/mesh-data'

export type ManifoldOp = 'union' | 'difference' | 'intersect'

type ManifoldModule = Awaited<ReturnType<typeof import('manifold-3d').default>>
let modulePromise: Promise<ManifoldModule> | null = null

/** Loads the WASM module once per worker. */
function manifold(): Promise<ManifoldModule> {
  modulePromise ??= import('manifold-3d').then(async ({ default: Module }) => {
    const wasm = await Module()
    wasm.setup()
    return wasm
  })
  return modulePromise
}

export class NotManifoldError extends Error {
  /** Operand that is not closed (0 = A). */
  readonly which: number
  constructor(which: number, status: string) {
    super(`mesh ${which} is not closed (${status})`)
    this.which = which
  }
}

/** Positions welded by exact value, so seams do not leave holes Manifold would reject. */
function weld(positions: Float32Array, indices: Uint32Array): { vert: Float32Array; tri: Uint32Array } {
  const map = new Map<string, number>()
  const remap = new Uint32Array(positions.length / 3)
  const out: number[] = []
  for (let v = 0; v < remap.length; v++) {
    const key = `${positions[v * 3]},${positions[v * 3 + 1]},${positions[v * 3 + 2]}`
    let w = map.get(key)
    if (w === undefined) {
      w = out.length / 3
      map.set(key, w)
      out.push(positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!)
    }
    remap[v] = w
  }
  const tri: number[] = []
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]!]!, b = remap[indices[t + 1]!]!, c = remap[indices[t + 2]!]!
    if (a !== b && b !== c && a !== c) tri.push(a, b, c)
  }
  return { vert: Float32Array.from(out), tri: Uint32Array.from(tri) }
}

/**
 * A ∘ B₁ ∘ B₂ …, all in the same space (the caller moves B into A's local space). Throws
 * NotManifoldError (with the operand index, 0 = A) when an input is not a closed solid.
 */
export async function manifoldBoolean(a: Pick<MeshData, 'positions' | 'indices'>, others: readonly Pick<MeshData, 'positions' | 'indices'>[], op: ManifoldOp): Promise<{ positions: Float32Array; indices: Uint32Array }> {
  const wasm = await manifold()
  const made: { delete(): void }[] = []
  const solid = (m: Pick<MeshData, 'positions' | 'indices'>, which: number) => {
    const { vert, tri } = weld(m.positions, m.indices)
    const mesh = new wasm.Mesh({ numProp: 3, vertProperties: vert, triVerts: tri })
    mesh.merge()
    let s
    try {
      s = new wasm.Manifold(mesh)
    } catch {
      throw new NotManifoldError(which, 'NotManifold')
    }
    made.push(s)
    const status = s.status()
    if (status !== 'NoError') throw new NotManifoldError(which, status)
    return s
  }
  try {
    let result = solid(a, 0)
    others.forEach((m, k) => {
      const b = solid(m, k + 1)
      result = op === 'union' ? result.add(b) : op === 'difference' ? result.subtract(b) : result.intersect(b)
      made.push(result)
    })
    const out = result.getMesh()
    const n = out.numProp
    const positions = new Float32Array((out.vertProperties.length / n) * 3)
    for (let v = 0; v < positions.length / 3; v++) {
      positions[v * 3] = out.vertProperties[v * n]!
      positions[v * 3 + 1] = out.vertProperties[v * n + 1]!
      positions[v * 3 + 2] = out.vertProperties[v * n + 2]!
    }
    return { positions, indices: Uint32Array.from(out.triVerts) }
  } finally {
    for (const m of made) m.delete()
  }
}
