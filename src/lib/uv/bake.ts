/**
 * UV & textures › Bake maps (B7.3). "Selected to active": the active mesh (with UVs) receives the
 * maps; the other selected meshes are the detailed source, brought into the active mesh's local
 * space. With a single mesh it bakes its own ambient occlusion. Bands of rows bake in parallel
 * workers; the result is dilated, encoded as PNG and put in the material (one undo step).
 */
import { toast } from '@/lib/notify/toast'
import { setMaterialMaps } from '@/core/commands/scene-commands'
import { createTexture } from '@/core/project/factory'
import { meshTargets, primaryMesh } from '@/core/project/scene-ops'
import { worldMatrix } from '@/core/project/world'
import { rasterCurvature, vertexCurvature } from '@/geometry/analysis/curvature'
import { dilate, heightToRgba, mergeBake, type BakeOptions, type BakeResult } from '@/geometry/bake/bake'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { invert, mirrors, multiply, transformPositions } from '@/geometry/mesh/transform'
import i18n from '@/i18n'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { runJob } from '@/lib/jobs/queue'
import { runInWorker } from '@/lib/jobs/worker-pool'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { setting } from '@/stores/settings-store'

const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`uv-textures.${key}`] as T | undefined) ?? fallback

/** Merges the source meshes into one, in the target's local space. */
function sourcesIn(targetId: string, sourceIds: string[]): MeshData {
  const scene = useDocumentStore.getState().history.present.scene
  const toLocal = invert(worldMatrix(scene, targetId))
  const positions: number[] = []
  const indices: number[] = []
  for (const id of sourceIds) {
    const node = scene.nodes[id]
    const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
    if (!mesh || !toLocal) continue
    const m = multiply(toLocal, worldMatrix(scene, id))
    const base = positions.length / 3
    for (const v of transformPositions(mesh.positions, m)) positions.push(v)
    const flip = mirrors(m)
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const [a, b, c] = [mesh.indices[t]!, mesh.indices[t + 1]!, mesh.indices[t + 2]!]
      indices.push(base + a, base + (flip ? c : b), base + (flip ? b : c))
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}

async function encodePng(rgba: Uint8ClampedArray, size: number): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size, size)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0)
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

/** Bakes `high` onto `low` (same space, `low` with UVs) as a background job, in bands of rows in parallel workers. */
export async function runBakeJob(low: MeshData, high: MeshData, name: string, options: Omit<BakeOptions, 'rows'>): Promise<BakeResult | null> {
  const { size } = options
  const bands = Math.max(1, setting('workers') || Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)))
  const rowsPer = Math.ceil(size / bands)
  return runJob({
    labelKey: 'bake.jobLabel',
    labelParams: { name, size },
    run: async ({ signal, setProgress }) => {
      const progress = new Array<number>(bands).fill(0)
      const parts = await Promise.all(
        Array.from({ length: bands }, (_, b) => {
          const rows: [number, number] = [b * rowsPer, Math.min(size, (b + 1) * rowsPer)]
          // Each band gets its own copies (structured clone): the document meshes are never transferred.
          return runInWorker('bake.maps', { low, high, options: { ...options, rows } }, {
            signal,
            onProgress: (p) => {
              progress[b] = p
              setProgress(progress.reduce((x, y) => x + y, 0) / bands * 0.9)
            },
          })
        }),
      )
      const merged: BakeResult = { ...parts[0]!, rows: [0, size], mask: new Uint8Array(size * size), hits: 0, texels: 0, normal: options.normal ? new Uint8ClampedArray(size * size * 4) : undefined, ao: options.ao ? new Uint8ClampedArray(size * size * 4) : undefined, ...(options.height ? { height: new Float32Array(size * size) } : {}) }
      for (const p of parts) mergeBake(merged, p)
      const pad = Math.max(2, Math.round(size / 128))
      if (merged.normal) dilate(merged.normal, merged.mask, size, pad, [128, 128, 255])
      if (merged.ao) dilate(merged.ao, merged.mask, size, pad, [255, 255, 255])
      setProgress(0.95)
      return merged
    },
  })
}

/** The baked maps as PNG textures for setMaterialMaps. */
export async function bakedTextures(result: BakeResult, name: string): Promise<Parameters<typeof setMaterialMaps>[1]> {
  const { size } = result
  const maps: Parameters<typeof setMaterialMaps>[1] = []
  if (result.normal) maps.push({ slot: 'normal', texture: createTexture(`${name} normal`, 'image/png', await encodePng(result.normal, size)) })
  if (result.ao) maps.push({ slot: 'ao', texture: createTexture(`${name} AO`, 'image/png', await encodePng(result.ao, size)) })
  if (result.height) {
    const { rgba } = heightToRgba(result.height, result.mask)
    dilate(rgba, result.mask, size, Math.max(2, Math.round(size / 128)), [128, 128, 128])
    maps.push({ slot: 'height', texture: createTexture(`${name} height`, 'image/png', await encodePng(rgba, size)) })
  }
  return maps
}

export async function bakeSelection(): Promise<void> {
  flushPendingEdits()
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  const targetId = primaryMesh(scene, selection.activeId)
  const target = targetId ? scene.nodes[targetId] : undefined
  const low = target?.kind === 'mesh' ? scene.meshes[target.meshId] : undefined
  if (!targetId || !target || !low) return void toast.info(i18n.t('bake.selectMesh'))
  if (!low.uvs) return void toast.info(i18n.t('bake.needUv', { name: target.name }))

  const sourceIds = meshTargets(scene, selection.ids).filter((id) => id !== targetId)
  const fromSelf = sourceIds.length === 0
  const wantNormal = opt('bakeNormal', true) && !fromSelf
  const wantAo = opt('bakeAo', true)
  const wantHeight = opt('bakeHeight', false) && !fromSelf
  if (!wantNormal && !wantAo && !wantHeight) return void toast.info(i18n.t(fromSelf ? 'bake.selfNeedsAo' : 'bake.nothing'))

  const size = Number(opt('textureResolution', '1024'))
  // The cage defaults to 2 % of the target's size when the option is not set.
  const high = fromSelf ? low : sourcesIn(targetId, sourceIds)
  const options: Omit<BakeOptions, 'rows'> = {
    size,
    normal: wantNormal,
    ao: wantAo,
    height: wantHeight,
    cage: Math.max(1e-5, opt('cageExtrusion', 0.02)),
    aoSamples: Math.max(1, Math.round(opt('aoSamples', 16))),
    aoDistance: Math.max(1e-4, opt('aoDistance', 0.5)),
  }
  const result = await runBakeJob(low, high, target.name, options)
  if (!result) return
  const maps = await bakedTextures(result, target.name)
  useDocumentStore.getState().execute(setMaterialMaps(targetId, maps))
  const coverage = result.texels ? Math.round((result.hits / result.texels) * 100) : 0
  if (!fromSelf && coverage < 90) toast.warning(i18n.t('bake.lowCoverage', { coverage }))
  else toast.success(i18n.t('bake.done', { name: target.name, maps: maps.map((m) => m.slot.toUpperCase()).join(' + ') }))
}

/**
 * UV › Bake curvature: a grey map of the active mesh's curvature (white = convex edges, black =
 * cavities, mid grey = flat) saved as a PNG, for masks in other tools. The same curvature
 * drives Paint › Mask inside the app.
 */
export async function bakeCurvatureMap(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(i18n.t('project.desktopOnly'))
  flushPendingEdits()
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  const targetId = primaryMesh(scene, selection.activeId)
  const target = targetId ? scene.nodes[targetId] : undefined
  const mesh = target?.kind === 'mesh' ? scene.meshes[target.meshId] : undefined
  if (!target || !mesh) return void toast.info(i18n.t('bake.selectMesh'))
  if (!mesh.uvs) return void toast.info(i18n.t('bake.needUv', { name: target.name }))
  const file = await api.fs.showSaveDialog({ title: i18n.t('bake.saveCurvature'), defaultPath: `${target.name} curvature.png`, filters: [{ name: 'PNG', extensions: ['png'] }] })
  if (!file) return
  const size = Number(opt('textureResolution', '1024'))
  const { rgba, mask } = rasterCurvature(mesh.uvs, mesh.indices, vertexCurvature(mesh), size)
  dilate(rgba, mask, size, Math.max(2, Math.round(size / 128)), [128, 128, 128])
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
  await api.fs.writeFile(file, await encodePng(rgba, size))
  toast.success(i18n.t('bake.curvatureSaved', { name: file.split(/[\\/]/).pop() ?? file }))
}
