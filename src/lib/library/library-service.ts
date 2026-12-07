import { toast } from '@/lib/notify/toast'
import { applyLibraryMaterial, cloneMaterialWithTextures, importContent, sceneToContent } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { createMeshNode, createProject, newId } from '@/core/project/factory'
import { addNode, extractSubscene, putMaterial, putMesh, putTexture, sceneStats } from '@/core/project/scene-ops'
import { createPrimitive } from '@/geometry/primitives'
import type { Scene } from '@/core/project/types'
import { renderThumbnailAsync } from '@/engine/thumbnails/render-thumbnail'
import i18n from '@/i18n'
import { deleteAssetFile, hasLibraryStorage, readAsset, writeAsset } from '@/library/storage'
import type { AssetOrigin, LibraryAsset } from '@/library/types'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useLibraryStore } from '@/stores/library-store'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)

function ensureStorage(): boolean {
  if (hasLibraryStorage()) return true
  toast.error(t('project.desktopOnly'))
  return false
}

/** Stores a scene as a library asset (file + thumbnail + metadata) in the current collection. */
export async function addSceneToLibrary(scene: Scene, name: string, origin: AssetOrigin, extra: Partial<LibraryAsset> = {}): Promise<LibraryAsset | null> {
  if (!ensureStorage()) return null
  const id = extra.id ?? newId('asset')
  const stats = sceneStats(scene)
  const asset: LibraryAsset = {
    id,
    name,
    origin,
    format: 'formax',
    vertices: stats.vertices,
    triangles: stats.triangles,
    textures: 0,
    rigged: false,
    animated: false,
    createdAt: new Date().toISOString(),
    thumbnail: await renderThumbnailAsync(scene),
    collectionId: useLibraryStore.getState().currentId,
    ...extra,
  }
  await writeAsset(id, { ...createProject(name), scene })
  useLibraryStore.getState().addAsset(asset)
  return asset
}

/** "Add to library" for the current selection (or the whole scene when nothing is selected). */
export async function addSelectionToLibrary(): Promise<void> {
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  const ids = selection.ids.length ? selection.ids : scene.rootIds
  if (ids.length === 0) return
  const sub = extractSubscene(scene, ids)
  const name = ids.length === 1 ? (scene.nodes[ids[0]!]?.name ?? t('library.title')) : history.present.name || t('project.untitled')
  try {
    const asset = await addSceneToLibrary(sub, name, 'modeled')
    if (asset) toast.success(t('library.added', { name: asset.name }))
  } catch (err) {
    console.error(err)
    toast.error(t('library.addError'))
  }
}

async function loadAssetScene(id: string): Promise<{ asset: LibraryAsset; scene: Scene } | null> {
  const asset = useLibraryStore.getState().assets.find((a) => a.id === id)
  if (!asset || !ensureStorage()) return null
  try {
    return { asset, scene: (await readAsset(id)).scene }
  } catch (err) {
    console.error(err)
    toast.error(t('library.readError', { name: asset.name }))
    return null
  }
}

/**
 * Paint & materials › Save material: stores the active mesh's material (with its textures) in the
 * library, on a preview sphere that gives it its thumbnail.
 */
export async function addMaterialToLibrary(): Promise<void> {
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  const node = selection.activeId ? scene.nodes[selection.activeId] : undefined
  if (node?.kind !== 'mesh') return void toast.info(t('jobs.selectMesh'))
  const source = scene.materials[node.materialId]
  if (!source) return
  const { material, textures } = cloneMaterialWithTextures(source, scene.textures)
  const meshId = newId('mesh')
  let preview = putMaterial(putMesh(createProject().scene, meshId, createPrimitive('sphere')), material)
  for (const tex of textures) preview = putTexture(preview, tex)
  preview = addNode(preview, createMeshNode(material.name, meshId, material.id))
  try {
    const asset = await addSceneToLibrary(preview, material.name, 'modeled', { kind: 'material', textures: textures.length })
    if (asset) toast.success(t('library.materialAdded', { name: asset.name }))
  } catch (err) {
    console.error(err)
    toast.error(t('library.addError'))
  }
}

/**
 * Opens an asset: a model is inserted into the current scene (one undo step) and framed; a
 * material goes onto the selected meshes (or, with none selected, comes in on its preview sphere).
 */
export async function openAsset(id: string): Promise<void> {
  const loaded = await loadAssetScene(id)
  if (!loaded) return
  // From Design 2D the model would land behind the canvas: show the 3D view first.
  useWorkspaceStore.getState().revealViewport()
  if (loaded.asset.kind === 'material') {
    const doc = useDocumentStore.getState()
    const targets = doc.selection.ids.filter((n) => doc.history.present.scene.nodes[n]?.kind === 'mesh')
    const material = Object.values(loaded.scene.materials)[0]
    if (targets.length && material) {
      doc.execute(applyLibraryMaterial(material, loaded.scene.textures, targets))
      toast.success(t('library.materialApplied', { name: loaded.asset.name, count: targets.length }))
      return
    }
  }
  let content = sceneToContent(loaded.scene)
  // Models generated before the description was kept in the scene: take it from the asset. The
  // roots remember the asset, so AI texturing them later updates it.
  const prompt = loaded.asset.prompt
  content = { ...content, nodes: content.nodes.map((n) => (content.rootIds.includes(n.id) ? { ...n, libraryAssetId: id, ...(prompt && !n.aiPrompt ? { aiPrompt: prompt } : {}) } : n)) }
  useDocumentStore.getState().execute(importContent(content, loaded.asset.name))
  coreEvents.emit('viewport:frame', { nodeIds: content.rootIds })
}

export async function duplicateAsset(id: string): Promise<void> {
  const loaded = await loadAssetScene(id)
  if (!loaded) return
  const { id: _old, ...rest } = loaded.asset
  const copy = await addSceneToLibrary(loaded.scene, t('library.copyOf', { name: loaded.asset.name }), loaded.asset.origin, {
    ...rest,
    name: t('library.copyOf', { name: loaded.asset.name }),
    createdAt: new Date().toISOString(),
  })
  if (copy) toast.success(t('library.duplicated', { name: loaded.asset.name }))
}

export async function renameAsset(id: string): Promise<void> {
  const asset = useLibraryStore.getState().assets.find((a) => a.id === id)
  if (!asset) return
  const name = await useDialogStore.getState().askPrompt({
    title: t('library.actions.rename'),
    initialValue: asset.name,
    confirmLabel: t('common.save'),
  })
  if (name && name !== asset.name) useLibraryStore.getState().updateAsset(id, { name })
}

export async function deleteAsset(id: string): Promise<void> {
  const asset = useLibraryStore.getState().assets.find((a) => a.id === id)
  if (!asset) return
  const ok = await useDialogStore.getState().askConfirm({
    title: t('library.deleteTitle', { name: asset.name }),
    description: t('library.deleteDescription'),
    confirmLabel: t('library.actions.delete'),
    danger: true,
  })
  if (!ok) return
  useLibraryStore.getState().removeAsset(id)
  if (hasLibraryStorage()) await deleteAssetFile(id).catch((err) => console.error('[library] delete failed', err))
}

/** Scene of an asset, for exporting it without inserting it in the document. */
export async function assetScene(id: string): Promise<{ name: string; scene: Scene } | null> {
  const loaded = await loadAssetScene(id)
  return loaded ? { name: loaded.asset.name, scene: loaded.scene } : null
}

/** Root of the node's tree that remembers a library asset (the node itself, or an ancestor). */
function libraryRoot(scene: Scene, nodeId: string): { rootId: string; assetId: string } | null {
  let node = scene.nodes[nodeId]
  while (node) {
    if (node.libraryAssetId) return { rootId: node.id, assetId: node.libraryAssetId }
    node = node.parentId ? scene.nodes[node.parentId] : undefined
  }
  return null
}

/**
 * After AI texturing: the library asset the object came from gets the textured version (file,
 * thumbnail, counts), so the library shows it as it is now. Silent when there is none.
 */
export async function refreshLibraryAssetFor(nodeId: string): Promise<void> {
  if (!hasLibraryStorage()) return
  const scene = useDocumentStore.getState().history.present.scene
  const link = libraryRoot(scene, nodeId)
  const asset = link && useLibraryStore.getState().assets.find((a) => a.id === link.assetId)
  if (!link || !asset) return
  try {
    const sub = extractSubscene(scene, [link.rootId])
    const stats = sceneStats(sub)
    await writeAsset(asset.id, { ...createProject(asset.name), scene: sub })
    useLibraryStore.getState().updateAsset(asset.id, { vertices: stats.vertices, triangles: stats.triangles, textures: Object.keys(sub.textures).length, thumbnail: await renderThumbnailAsync(sub) })
  } catch (err) {
    console.error('[library] could not update the asset after texturing', err)
  }
}
