/**
 * Out-of-date textures (ADR 0035). Remeshing, sculpting, editing or unwrapping a textured mesh
 * gives it a new mesh; the node keeps the one its textures were made for (`textureMesh`). From
 * there the texture can be:
 *  - transferred: the old maps repainted on the new mesh (unwrapped first if it has no UVs), the
 *    same look exactly, locally and in a few seconds;
 *  - regenerated with AI: painted again on the new mesh with the model's reference image, so the
 *    style stays the one it was generated with;
 *  - kept as it is.
 */
import { aiReferenceOf, keepTexture, retextureMesh } from '@/core/commands/scene-commands'
import { createTexture } from '@/core/project/factory'
import { textureOutOfDate } from '@/core/project/scene-ops'
import type { TextureSlot } from '@/core/project/types'
import { dilate } from '@/geometry/bake/bake'
import { mergeTransfer, type SourceMap, type TransferResult } from '@/geometry/bake/transfer'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import i18n from '@/i18n'
import { exclusiveAiTask } from '@/lib/ai/busy'
import { textureNode } from '@/lib/ai/texture'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { runJob } from '@/lib/jobs/queue'
import { runInWorker } from '@/lib/jobs/worker-pool'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { setting } from '@/stores/settings-store'

const scene = () => useDocumentStore.getState().history.present.scene
const activeNode = () => useDocumentStore.getState().selection.activeId

/** Colour a map's empty texels start from (before dilation fills them from their neighbours). */
const BACKGROUND: Partial<Record<TextureSlot, [number, number, number]>> = { normal: [128, 128, 255], ao: [255, 255, 255], metallic: [0, 0, 0], emission: [0, 0, 0] }

async function decode(data: Uint8Array, mime: string): Promise<SourceMap> {
  const bitmap = await createImageBitmap(new Blob([data.slice()], { type: mime }))
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data }
}

async function encodePng(rgba: Uint8ClampedArray, size: number): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size, size)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0)
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

const diagonal = (m: MeshData) => {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < m.positions.length; i++) {
    const k = i % 3
    min[k] = Math.min(min[k]!, m.positions[i]!)
    max[k] = Math.max(max[k]!, m.positions[i]!)
  }
  return Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) || 1
}

/** Whether the AI can paint the node again in its original style (it has a reference image). */
export const canRegenerate = (nodeId: string | null): boolean => !!aiReferenceOf(scene(), nodeId)

/** Repaints the textures made for the old mesh onto the current one (one undo step). */
export async function transferTexture(nodeId: string | null = activeNode()): Promise<boolean> {
  flushPendingEdits()
  const s = scene()
  const node = nodeId ? s.nodes[nodeId] : undefined
  if (!nodeId || node?.kind !== 'mesh' || !textureOutOfDate(s, nodeId)) {
    toast.info(i18n.t('textureSync.nothing'))
    return false
  }
  const source = s.meshes[node.textureMesh!]!
  const current = s.meshes[node.meshId]!
  const material = s.materials[node.materialId]
  const slots = Object.entries(material?.maps ?? {}).filter((e): e is [TextureSlot, string] => !!e[1] && !!s.textures[e[1]])
  if (!source.uvs || !slots.length) {
    toast.info(i18n.t('textureSync.noSource'))
    return false
  }
  const name = node.name
  const result = await runJob({
    labelKey: 'textureSync.jobLabel',
    labelParams: { name },
    run: async ({ signal, setProgress }) => {
      const maps: Record<string, SourceMap> = {}
      for (const [slot, id] of slots) {
        const tex = s.textures[id]!
        maps[slot] = { ...(await decode(tex.data, tex.mime)), ...(slot === 'normal' ? { normal: true } : {}) }
      }
      // A remeshed or sculpted-from-scratch mesh has no UVs yet: unwrap it first.
      const target = current.uvs ? current : await runInWorker('uv.smartUnwrap', { mesh: current, options: { margin: 0.01, rotate: true, angleLimit: 66 } }, { signal })
      setProgress(0.1)
      const size = Math.min(4096, Math.max(512, ...Object.values(maps).map((m) => Math.max(m.width, m.height))))
      const options = { size, cage: diagonal(target) * 0.03 }
      const bands = Math.max(1, setting('workers') || Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)))
      const rowsPer = Math.ceil(size / bands)
      const progress = new Array<number>(bands).fill(0)
      const parts = await Promise.all(
        Array.from({ length: bands }, (_, b) =>
          runInWorker('texture.transfer', { source, maps, target, options: { ...options, rows: [b * rowsPer, Math.min(size, (b + 1) * rowsPer)] as [number, number] } }, {
            signal,
            onProgress: (p) => {
              progress[b] = p
              setProgress(0.1 + (progress.reduce((x, y) => x + y, 0) / bands) * 0.8)
            },
          }),
        ),
      )
      const merged: TransferResult = { size, rows: [0, size], maps: Object.fromEntries(Object.keys(maps).map((k) => [k, new Uint8ClampedArray(size * size * 4)])), mask: new Uint8Array(size * size), rayHits: 0, nearest: 0 }
      for (const p of parts) mergeTransfer(merged, p)
      const pad = Math.max(4, Math.round(size / 64))
      const out: { slot: TextureSlot; texture: ReturnType<typeof createTexture> }[] = []
      for (const [slot] of slots) {
        const rgba = merged.maps[slot]!
        dilate(rgba, merged.mask, size, pad, BACKGROUND[slot] ?? [128, 128, 128])
        // Texels dilation did not reach: the slot's neutral value, opaque.
        const bg = BACKGROUND[slot] ?? [128, 128, 128]
        for (let p = 0; p < size * size; p++) if (rgba[p * 4 + 3] === 0) rgba.set([...bg, 255], p * 4)
        out.push({ slot, texture: createTexture(`${name} ${slot}`, 'image/png', await encodePng(rgba, size)) })
      }
      setProgress(0.98)
      return { mesh: current.uvs ? null : target, maps: out }
    },
  })
  if (!result) return false
  useDocumentStore.getState().execute(retextureMesh(nodeId, result.mesh, result.maps))
  toast.success(i18n.t('textureSync.transferred', { name }))
  return true
}

/** Paints the current mesh again with AI, from the reference image the model was textured with. */
export function regenerateTexture(nodeId: string | null = activeNode()): Promise<void> {
  return exclusiveAiTask('texture', async () => {
    const outcome = await textureNode({ nodeId, interactive: true })
    if ('refused' in outcome) toast.info(i18n.t(outcome.refused.key, outcome.refused.params ?? {}))
  })
}

/** Leaves the texture as it is on the changed mesh. */
export function keepCurrentTexture(nodeId: string | null = activeNode()): void {
  if (nodeId && textureOutOfDate(scene(), nodeId)) useDocumentStore.getState().execute(keepTexture(nodeId))
}
