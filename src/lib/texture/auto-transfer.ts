/**
 * Settings › Viewport › "When a textured mesh changes" = transfer (ADR 0035): out-of-date textures
 * are transferred on their own, without the viewport notice. Never while sculpting or editing
 * (each stroke or edit would start a transfer): when the mode is left. Each state is tried once,
 * so undoing a transfer does not start it again (the notice shows instead), and a transfer that
 * cannot run (no maps with UVs) is not retried in a loop.
 */
import { textureOutOfDate } from '@/core/project/scene-ops'
import { useDocumentStore } from '@/stores/document-store'
import { useEditStore } from '@/stores/edit-store'
import { useSculptStore } from '@/stores/sculpt-store'
import { setting, useSettingsStore } from '@/stores/settings-store'
import type { Scene } from '@/core/project/types'

/** Pure: the first out-of-date mesh node not tried yet, and its key. */
export function nextAutoTransfer(scene: Scene, tried: ReadonlySet<string>): { nodeId: string; key: string } | null {
  for (const n of Object.values(scene.nodes)) {
    if (n.kind !== 'mesh' || !textureOutOfDate(scene, n.id)) continue
    const key = `${n.id}:${n.meshId}:${n.textureMesh}`
    if (!tried.has(key)) return { nodeId: n.id, key }
  }
  return null
}

let started = false

export function startAutoTransfer(transfer: (nodeId: string) => Promise<unknown>): void {
  if (started) return
  started = true
  const tried = new Set<string>()
  let running = false
  const check = () => {
    if (running || setting('textureOnMeshChange') !== 'transfer') return
    if (useEditStore.getState().active || useSculptStore.getState().binding) return
    const next = nextAutoTransfer(useDocumentStore.getState().history.present.scene, tried)
    if (!next) return
    tried.add(next.key)
    running = true
    void transfer(next.nodeId)
      .catch((err) => console.error('[texture] auto transfer', err))
      .finally(() => {
        running = false
        check()
      })
  }
  useDocumentStore.subscribe((s, prev) => s.history.present !== prev.history.present && check())
  useEditStore.subscribe((s, prev) => s.active !== prev.active && check())
  useSculptStore.subscribe((s, prev) => s.binding !== prev.binding && check())
  useSettingsStore.subscribe((s, prev) => s.values.textureOnMeshChange !== prev.values.textureOnMeshChange && check())
}
