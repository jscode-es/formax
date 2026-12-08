import { toast } from '@/lib/notify/toast'
import { applyLibraryMaterial, cloneMaterialWithTextures, contentBounds, importContent, sceneToContent, type ImportedContent } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { createMeshNode, createProject, newId } from '@/core/project/factory'
import { addNode, extractSubscene, putMaterial, putMesh, putTexture, sceneStats } from '@/core/project/scene-ops'
import { createPrimitive } from '@/geometry/primitives'
import type { Scene } from '@/core/project/types'
import type { CommandGroup } from '@/core/commands/command'
import { renderThumbnailAsync } from '@/engine/thumbnails/render-thumbnail'
import i18n from '@/i18n'
import { deleteAssetFile, hasLibraryStorage, readAsset, writeAsset } from '@/library/storage'
import type { AssetOrigin, LibraryAsset } from '@/library/types'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { scopeOf, storageOf, useLibraryStore } from '@/stores/library-store'
import { ensureProjectLibrary } from './project-library'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)

/** Where an asset's file lives (its library, for the open project). */
const where = (asset: LibraryAsset) => storageOf(scopeOf(asset), useLibraryStore.getState().projectId)

/** Copies assets to the other library ("Copy to General" / "Copy to project"). */
export async function copyAssetsTo(ids: readonly string[], target: 'project' | 'general'): Promise<void> {
  if (!ensureStorage()) return
  const count = await useLibraryStore.getState().copyAssets(ids, target)
  if (count) toast.success(t(target === 'general' ? 'library.copiedToGeneral' : 'library.copiedToProject', { count }))
}

function ensureStorage(): boolean {
  if (hasLibraryStorage()) return true
  toast.error(t('project.desktopOnly'))
  return false
}

/**
 * Stores a scene as a library asset (file + thumbnail + metadata). Models go to the open project's
 * library (or `extra.scope`), materials to the general one (ADR 0037); in the open folder when the
 * panel shows that library.
 */
export async function addSceneToLibrary(scene: Scene, name: string, origin: AssetOrigin, extra: Partial<LibraryAsset> = {}): Promise<LibraryAsset | null> {
  if (!ensureStorage()) return null
  const id = extra.id ?? newId('asset')
  const stats = sceneStats(scene)
  const scope = extra.kind === 'material' ? 'general' : (extra.scope ?? 'project')
  // Never lose an asset because the project library is not loaded yet (or was reloaded).
  if (scope === 'project') await ensureProjectLibrary()
  const lib = useLibraryStore.getState()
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
    collectionId: lib.view === scope ? lib.currentId : null,
    ...extra,
    scope,
  }
  await writeAsset(storageOf(scope, lib.projectId), id, { ...createProject(name), scene })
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
    return { asset, scene: (await readAsset(where(asset), id)).scene }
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
  const roots = insertLoaded(id, loaded, null)
  if (roots.length) coreEvents.emit('viewport:frame', { nodeIds: roots })
}

/**
 * Several assets at once (library multi-selection): the models go into the scene side by side
 * along X (a row centred on the origin, so they don't overlap) as one undo step, all selected
 * and framed. Materials go onto the meshes that were selected before, as with one.
 */
export async function openAssets(ids: readonly string[]): Promise<void> {
  if (ids.length <= 1) return ids[0] ? openAsset(ids[0]) : undefined
  useWorkspaceStore.getState().revealViewport()
  const group: CommandGroup = { key: newId('lib'), labelKey: 'history.libraryInsert', labelParams: { count: ids.length } }
  const doc = useDocumentStore.getState()
  const targets = doc.selection.ids.filter((n) => doc.history.present.scene.nodes[n]?.kind === 'mesh')
  const models: { name: string; content: ImportedContent; min: number; width: number }[] = []
  for (const id of ids) {
    const loaded = await loadAssetScene(id)
    if (!loaded) continue
    if (applyMaterialAsset(loaded, targets, group)) continue
    const content = assetContent(id, loaded)
    const b = contentBounds(content)
    models.push({ name: loaded.asset.name, content, min: b ? b.min[0] : 0, width: b ? b.max[0] - b.min[0] : 0 })
  }
  if (!models.length) return
  const gap = Math.max(0.2, 0.25 * Math.max(...models.map((m) => m.width)))
  const total = models.reduce((sum, m) => sum + m.width, 0) + gap * (models.length - 1)
  let x = -total / 2
  const roots: string[] = []
  for (const m of models) {
    const content = shiftRoots(m.content, x - m.min)
    x += m.width + gap
    useDocumentStore.getState().execute({ ...importContent(content, m.name), group })
    roots.push(...content.rootIds)
  }
  useDocumentStore.getState().selectMany(roots, 'replace')
  coreEvents.emit('viewport:frame', { nodeIds: roots })
}

/** Puts a loaded asset in the document; returns the new root nodes (none for a material applied to the selection). */
function insertLoaded(id: string, loaded: LoadedAsset, group: CommandGroup | null): string[] {
  const doc = useDocumentStore.getState()
  const targets = doc.selection.ids.filter((n) => doc.history.present.scene.nodes[n]?.kind === 'mesh')
  if (applyMaterialAsset(loaded, targets, group)) return []
  const content = assetContent(id, loaded)
  doc.execute({ ...importContent(content, loaded.asset.name), ...(group ? { group } : {}) })
  return content.rootIds
}

type LoadedAsset = { asset: LibraryAsset; scene: Scene }

/** A material asset onto the given meshes; false when it is not a material or there are none (it then comes in on its sphere). */
function applyMaterialAsset(loaded: LoadedAsset, targets: string[], group: CommandGroup | null): boolean {
  if (loaded.asset.kind !== 'material' || !targets.length) return false
  const material = Object.values(loaded.scene.materials)[0]
  if (!material) return false
  useDocumentStore.getState().execute({ ...applyLibraryMaterial(material, loaded.scene.textures, targets), ...(group ? { group } : {}) })
  toast.success(t('library.materialApplied', { name: loaded.asset.name, count: targets.length }))
  return true
}

/** The asset's scene as content to insert; the roots remember the asset (AI texturing them later updates it). */
function assetContent(id: string, loaded: LoadedAsset): ImportedContent {
  const content = sceneToContent(loaded.scene)
  // Models generated before the description was kept in the scene: take it from the asset.
  const prompt = loaded.asset.prompt
  return { ...content, nodes: content.nodes.map((n) => (content.rootIds.includes(n.id) ? { ...n, libraryAssetId: id, ...(prompt && !n.aiPrompt ? { aiPrompt: prompt } : {}) } : n)) }
}

/** Moves the content's root nodes along X. */
function shiftRoots(content: ImportedContent, dx: number): ImportedContent {
  if (!dx) return content
  return {
    ...content,
    nodes: content.nodes.map((n) => {
      if (!content.rootIds.includes(n.id)) return n
      const [px, py, pz] = n.transform.position
      return { ...n, transform: { ...n.transform, position: [px + dx, py, pz] } }
    }),
  }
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
  if (hasLibraryStorage()) await deleteAssetFile(where(asset), id).catch((err) => console.error('[library] delete failed', err))
}

/** Deletes several assets after one confirmation (library multi-selection). */
export async function deleteAssets(ids: readonly string[]): Promise<void> {
  if (ids.length <= 1) return ids[0] ? deleteAsset(ids[0]) : undefined
  const assets = useLibraryStore.getState().assets.filter((a) => ids.includes(a.id))
  if (!assets.length) return
  const ok = await useDialogStore.getState().askConfirm({
    title: t('library.deleteManyTitle', { count: assets.length }),
    description: t('library.deleteManyDescription'),
    confirmLabel: t('library.actions.delete'),
    danger: true,
  })
  if (!ok) return
  for (const asset of assets) {
    useLibraryStore.getState().removeAsset(asset.id)
    if (hasLibraryStorage()) await deleteAssetFile(where(asset), asset.id).catch((err) => console.error('[library] delete failed', err))
  }
  toast.success(t('library.deletedMany', { count: assets.length }))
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
    await writeAsset(where(asset), asset.id, { ...createProject(asset.name), scene: sub })
    useLibraryStore.getState().updateAsset(asset.id, { vertices: stats.vertices, triangles: stats.triangles, textures: Object.keys(sub.textures).length, thumbnail: await renderThumbnailAsync(sub) })
  } catch (err) {
    console.error('[library] could not update the asset after texturing', err)
  }
}
