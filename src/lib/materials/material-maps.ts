/**
 * Texture maps of the active object's material (B8.1): load one from an image file,
 * or remove it. Loading goes through setMaterialMaps, so a material shared with other
 * objects is copied first (the change affects only this object).
 */
import { setMaterialMaps, updateMaterial } from '@/core/commands/scene-commands'
import { createTexture } from '@/core/project/factory'
import type { TextureSlot } from '@/core/project/types'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'

export const MAP_SLOTS: TextureSlot[] = ['albedo', 'normal', 'roughness', 'metallic', 'ao', 'height', 'emission']

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

export async function loadMaterialMap(nodeId: string, slot: TextureSlot): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(i18n.t('project.desktopOnly'))
  const [path] = await api.fs.showOpenDialog({
    title: i18n.t('material.loadMap', { slot: i18n.t(`material.slots.${slot}`) }),
    filters: [{ name: i18n.t('material.images'), extensions: Object.keys(MIME) }],
  })
  if (!path) return
  const name = path.split(/[\\/]/).pop() ?? 'texture'
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const mime = MIME[ext]
  if (!mime) return void toast.error(i18n.t('material.unsupported'))
  try {
    const data = await api.fs.readFile(path)
    // Check it really decodes before putting it in the document.
    if (typeof createImageBitmap === 'function') (await createImageBitmap(new Blob([data.slice()], { type: mime }))).close()
    useDocumentStore.getState().execute(setMaterialMaps(nodeId, [{ slot, texture: createTexture(name, mime, data) }], 'history.material'))
  } catch (err) {
    console.error(err)
    toast.error(i18n.t('material.loadFailed', { name }))
  }
}

export function removeMaterialMap(materialId: string, slot: TextureSlot): void {
  const scene = useDocumentStore.getState().history.present.scene
  const material = scene.materials[materialId]
  if (!material?.maps[slot]) return
  const maps = { ...material.maps }
  delete maps[slot]
  const paintLayers = { ...material.paintLayers }
  delete paintLayers[slot]
  useDocumentStore.getState().execute(updateMaterial(materialId, { maps, paintLayers: Object.keys(paintLayers).length ? paintLayers : undefined }))
}
