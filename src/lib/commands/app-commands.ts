import { exportProjectWithLibrary } from '@/lib/project/project-pack'
import { addPrimitive, assignNewMaterials, deleteNodes, duplicateNodes, countPieces, joinMeshNodes, separateMeshNode } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { groundPositions } from '@/core/project/ground'
import type { PrimitiveKind } from '@/geometry/primitives'
import i18n from '@/i18n'
import { generateImages } from '@/lib/ai/image-studio'
import { addMaterialToLibrary, addSelectionToLibrary, assetScene, deleteAsset, deleteAssets, duplicateAsset, openAsset, openAssets, renameAsset } from '@/lib/library/library-service'
import {
  deleteSelection as deleteEditSelection, bevel, extrude, inset, knife, loopCutSelected, selectAllElements, selectElement, setSelectMode,
  toggleEditMode,
} from '@/lib/edit/edit-mode'
import { checkAiHealth, generateModel } from '@/lib/ai/generate'
import { textureSelection } from '@/lib/ai/texture'
import { keepCurrentTexture, regenerateTexture, transferTexture } from '@/lib/texture/retexture'
import { startAutoTransfer } from '@/lib/texture/auto-transfer'
import { improvePromptWithAgent, reviewSelectionWithAgent } from '@/lib/ai/art-director'
import { exportUvTemplate } from '@/lib/uv/uv-template'
import { deleteActiveAnimationClip, newAnimationClip, renameActiveAnimationClip, selectClip } from '@/lib/animation/clips'
import { useLibraryStore } from '@/stores/library-store'
import { toast } from '@/lib/notify/toast'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useOptionsStore } from '@/stores/options-store'
import { useViewportStore, type ShadingMode } from '@/stores/viewport-store'
import { WORKSPACE_IDS, type WorkspaceId } from '@/workspaces/registry'
import { runBoolean } from '@/lib/jobs/boolean-jobs'
import { analyzeSelection, decimateSelection, lodsForSelection, hardSurfaceSelection, mergeSelectedByDistance, repairSelection, runMeshTask, subdivideSelection, voxelRemeshSelection } from '@/lib/jobs/mesh-jobs'
import { useEditStore } from '@/stores/edit-store'
import { useTimelineStore } from '@/stores/timeline-store'
import { exportModels, importModels } from '@/lib/project/import-export'
import { newProject, openProject, saveProject, saveProjectAs } from '@/lib/project/project-files'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useJobsStore } from '@/stores/jobs-store'
import { useLayoutStore } from '@/stores/layout-store'
import { useToolStore } from '@/stores/tool-store'
import { editSculptMask, sculptRedo, sculptUndo, loadBrushAlpha, makeSculptPolygroups, clearSculptPolygroups, maskSculptPolygroup } from '@/lib/sculpt/sculpt-mode'
import { makeSolid, runPrintChecks, scaleToSize } from '@/lib/print/print-3d'
import { bakeCurvatureMap, bakeSelection } from '@/lib/uv/bake'
import { paintRedo, paintUndo } from '@/lib/paint/paint-mode'
import { weightRedo, weightUndo } from '@/lib/rig/weight-paint-mode'
import { checkUpdates } from '@/lib/app/updates'
import { log } from '@/lib/logging/logger'
import { compareWithOriginal } from '@/lib/retopo/compare'
import { reconstructFromPoints } from '@/lib/retopo/reconstruct'
import { quadRemeshSelection } from '@/lib/retopo/quad-remesh'
import { clearSeams, projectSelectionFromView, seamsFromUvIslands, unwrapBySeams } from '@/lib/uv/seam-mode'
import { toggleKeyAtCurrent, transformCommand } from '@/lib/animation/animation-mode'
import { generateArmatureMotion } from '@/lib/animation/motion'
import { importMocap } from '@/lib/animation/mocap'
import { importVideoMotion } from '@/lib/animation/video-motion'
import { addSceneLight, addThreePoint, addViewCamera, renderToFile, renderSpriteSheet, loadEnvironmentMap, clearEnvironmentMap } from '@/lib/render/render'
import { addBone, autoRig, bindSelection, mirrorSelectedArmature, resetSelectedPose, unbindSelection } from '@/lib/rig/rig'
import { addIkTargetToSelection, applyIk, removeIkTargetFromSelection } from '@/lib/rig/ik'
import { canvasRedo, canvasUndo, importImage, newCanvas, useCanvasAsTexture } from '@/lib/canvas2d/canvas-mode'
import { exportCanvasImage, exportSpriteSheet } from '@/lib/canvas2d/canvas-export'
import { resetLayout } from '@/lib/layout/ui-state'
import { useNotificationStore } from '@/stores/notification-store'

/**
 * App-level command registry used by menus, toolbars, shortcuts and (later) the command palette.
 * Each feature block registers its handlers with `registerCommand`. Unknown ids are logged so
 * UI can be wired before the feature exists — see docs/progress.md.
 */
type Handler = () => void
const handlers = new Map<string, Handler>()

export function registerCommand(id: string, handler: Handler): void {
  handlers.set(id, handler)
}

export function unregisterCommand(id: string): void {
  handlers.delete(id)
}

export function hasCommand(id: string): boolean {
  return handlers.has(id)
}

type ArgHandler = (arg: string) => void
const argHandlers = new Map<string, ArgHandler>()

/** Commands that take one argument, invoked as "prefix:arg" (e.g. "library.open:<assetId>"). */
export function registerArgCommand(prefix: string, handler: ArgHandler): void {
  argHandlers.set(prefix, handler)
}

/** True when `id` (plain or "prefix:arg") has a handler. */
export function canExecute(id: string): boolean {
  if (handlers.has(id)) return true
  const sep = id.indexOf(':')
  return sep > 0 && argHandlers.has(id.slice(0, sep))
}

export function executeCommand(id: string): void {
  const handler = handlers.get(id)
  if (handler) {
    log('info', 'command', id)
    return handler()
  }
  const sep = id.indexOf(':')
  if (sep > 0) {
    const argHandler = argHandlers.get(id.slice(0, sep))
    if (argHandler) {
      log('info', 'command', id)
      return argHandler(id.slice(sep + 1))
    }
  }
  log('warn', 'command', `${id} (not implemented yet)`)
  console.info(`[commands] "${id}" not implemented yet`)
}

const doc = () => useDocumentStore.getState()

// ── App / view ─────────────────────────────────────────────────────────────
registerCommand('app.quit', () => window.formax?.window.close())
registerCommand('view.toggleLeftPanel', () => useLayoutStore.getState().togglePanel('left'))
registerCommand('view.toggleBottomPanel', () => useLayoutStore.getState().togglePanel('bottom'))
registerCommand('view.toggleRightPanel', () => useLayoutStore.getState().togglePanel('right'))
registerCommand('ai.toggleAssistant', () => useLayoutStore.getState().togglePanel('assistant'))
registerCommand('view.library', () => {
  const layout = useLayoutStore.getState()
  layout.setSidebarView('library')
  if (!layout.panels.left) layout.togglePanel('left')
})
registerCommand('view.fullscreen', () => {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
})

registerCommand('view.frameSelection', () => coreEvents.emit('viewport:frame', { nodeIds: doc().selection.ids }))
for (const preset of ['front', 'back', 'right', 'left', 'top', 'bottom'] as const) {
  registerCommand(`view.${preset}`, () => coreEvents.emit('viewport:view', { preset }))
}
registerCommand('view.toggleProjection', () => coreEvents.emit('viewport:projection', {}))
registerCommand('view.toggleXray', () => useViewportStore.getState().toggleXray())

// ── Mesh edit mode (B5) ────────────────────────────────────────────────────
registerCommand('modeling.toggleEdit', () => toggleEditMode())
registerCommand('modeling.extrude', () => extrude())
registerCommand('modeling.inset', () => inset())
registerCommand('modeling.loopCut', () => loopCutSelected())
registerCommand('modeling.bevel', () => bevel())
registerCommand('modeling.knife', () => knife())
// Side bar entries of Modeling (they were placeholders as tools).
registerCommand('modeling.tool.bevel', () => bevel())
registerCommand('modeling.tool.knife', () => knife())
registerCommand('modeling.deleteElements', () => deleteEditSelection())
for (const mode of ['vertex', 'edge', 'face'] as const) {
  registerCommand(`selection.mode.${mode}`, () => {
    if (!editing()) toggleEditMode()
    setSelectMode(mode)
  })
}
registerCommand('selection.mode.object', () => editing() && toggleEditMode())

// ── Tools ──────────────────────────────────────────────────────────────────
for (const tool of ['select', 'move', 'rotate', 'scale']) {
  registerCommand(`modeling.tool.${tool}`, () => useToolStore.getState().setTool('modeling', tool))
}

// ── Project / history ──────────────────────────────────────────────────────
registerCommand('project.new', () => void newProject())
registerCommand('project.open', () => void openProject())
registerCommand('project.save', () => void saveProject())
registerCommand('project.saveAs', () => void saveProjectAs())
registerCommand('project.exportPack', () => void exportProjectWithLibrary())
registerCommand('project.versions', () => useDialogStore.getState().setVersionsOpen(true))
registerCommand('io.import', () => void importModels())
registerCommand('io.export', () => void exportModels())
registerCommand('export.run', () => void exportModels())
// Export › Formats: export straight away in that format (it also becomes the selected format).
for (const [id, format] of [['glb', 'glb'], ['fbx', 'fbx'], ['obj', 'obj'], ['stl', 'stl'], ['usd', 'usd'], ['threeMf', '3mf']] as const) {
  registerCommand(`export.${id}`, () => {
    useOptionsStore.getState().setValue('export.exportFormat', format)
    void exportModels()
  })
}

registerCommand('ai.generate', () => void generateModel())
registerCommand('ai.generateImages', () => void generateImages())
registerCommand('ai.texture', () => void textureSelection())
// Out-of-date textures after the mesh changed (ADR 0035).
registerCommand('texture.transfer', () => void transferTexture())
registerCommand('texture.regenerate', () => void regenerateTexture())
registerCommand('texture.keep', () => keepCurrentTexture())
startAutoTransfer((nodeId) => transferTexture(nodeId))
registerCommand('ai.review', () => void reviewSelectionWithAgent())
registerCommand('ai.improvePrompt', () => void improvePromptWithAgent())
registerCommand('paint-materials.aiTexture', () => void textureSelection())
// AI › History: generated models are saved to the library; show only those.
registerCommand('ai.generationHistory', () => {
  useLibraryStore.getState().setOrigin('ai')
  executeCommand('view.library')
})
registerCommand('paint-materials.newMaterial', () => {
  const ids = doc().selection.ids.filter((id) => doc().history.present.scene.nodes[id]?.kind === 'mesh')
  if (!ids.length) return void toast.info(i18n.t('jobs.selectMesh'))
  doc().execute(assignNewMaterials(ids, (name) => i18n.t('materials.newMaterialName', { name })))
})
registerCommand('uv-textures.exportTemplate', () => void exportUvTemplate())
// Planned, not built yet: say so instead of doing nothing.
// AI › Presets: the palette, filtered to the presets.
registerCommand('ai.aiPresets', () => useDialogStore.getState().setPaletteOpen(true, i18n.t('aiPresets.search')))
// Paint & materials › Material library: the library, showing only materials.
registerCommand('paint-materials.materialLibrary', () => {
  useLibraryStore.getState().setOrigin('material')
  executeCommand('view.library')
})
registerCommand('paint-materials.saveMaterial', () => void addMaterialToLibrary())
// Animation clips (ADR 0017).
registerCommand('animation.newClip', () => void newAnimationClip())
registerCommand('animation.clip.rename', () => void renameActiveAnimationClip())
registerCommand('animation.clip.delete', () => void deleteActiveAnimationClip())
registerArgCommand('animation.clip', (id) => selectClip(id))
// Export › Profiles (sidebar): same as choosing the profile in the options.
for (const [id, profile] of [['profileUnity', 'unity'], ['profileUnreal', 'unreal'], ['profileGodot', 'godot'], ['profileWeb', 'web'], ['profilePrint', 'print']] as const) {
  registerCommand(`export.${id}`, () => executeCommand(`export.profile:${profile}`))
}
registerCommand('ai.models', () => {
  useDialogStore.getState().setModelsOpen(true)
  void checkAiHealth()
})

// ── Library ────────────────────────────────────────────────────────────────
registerCommand('jobs.open', () => useJobsStore.getState().setPanelOpen(true))
// Smooth / flat shading live in the built-in plugin formax.shading (B17.1); the internal job
// stays as the fallback for when plugins are turned off in Settings.
registerCommand('modeling.smoothNormals', () =>
  hasCommand('plugin.formax.shading.smooth') ? executeCommand('plugin.formax.shading.smooth') : void runMeshTask('mesh.smoothNormals', 'jobs.tasks.smoothNormals'),
)
registerCommand('modeling.flatNormals', () =>
  hasCommand('plugin.formax.shading.flat') ? executeCommand('plugin.formax.shading.flat') : void runMeshTask('mesh.flatNormals', 'jobs.tasks.flatNormals'),
)
/** Value of an options-panel field (e.g. 'ai.hardSurfaceAngle'). */
function optValue<T>(key: string, fallback: T): T {
  return (useOptionsStore.getState().values[key] as T | undefined) ?? fallback
}

registerCommand('modeling.mergeByDistance', () => void mergeSelectedByDistance())
// Rest the selected objects on the grid (lowest point at y = 0), each on its own; keys when animated.
registerCommand('modeling.dropToGround', () => {
  const doc = useDocumentStore.getState()
  const items = groundPositions(doc.history.present.scene, doc.selection.ids)
  if (!doc.selection.ids.length) return void toast.info(i18n.t('modeling.groundSelect'))
  if (!items.length) return void toast.info(i18n.t('modeling.groundAlready'))
  doc.execute(transformCommand(items.map(({ id, position }) => ({ id, transform: { position } }))))
})
registerCommand('modeling.join', () => {
  const doc = useDocumentStore.getState()
  const scene = doc.history.present.scene
  const meshes = doc.selection.ids.filter((id) => scene.nodes[id]?.kind === 'mesh')
  const active = doc.selection.activeId && meshes.includes(doc.selection.activeId) ? doc.selection.activeId : meshes.at(-1)
  if (!active || meshes.length < 2) {
    toast.info(i18n.t('modeling.joinSelect'))
    return
  }
  const skinned = meshes.filter((id) => (scene.nodes[id] as { skinId?: string }).skinId)
  if (skinned.includes(active) || skinned.length === meshes.length - 1) {
    toast.info(i18n.t('modeling.joinSkinned'))
    return
  }
  const weld = Math.max(0, Number(optValue('modeling.joinWeld', 0.001)) || 0)
  doc.execute(joinMeshNodes(active, meshes, weld))
  toast.success(i18n.t('modeling.joined', { n: meshes.length - skinned.length, name: scene.nodes[active]!.name }))
})
// A mesh made of loose pieces (a generated pair of shoes) becomes one object per piece.
registerCommand('modeling.separate', () => {
  const doc = useDocumentStore.getState()
  const scene = doc.history.present.scene
  const id = doc.selection.activeId
  const node = id ? scene.nodes[id] : undefined
  if (!id || node?.kind !== 'mesh') return void toast.info(i18n.t('modeling.separateSelect'))
  if (node.skinId) return void toast.info(i18n.t('modeling.separateSkinned'))
  const group = optValue<boolean>('modeling.separateGroup', true)
  const triangles = (scene.meshes[node.meshId]?.indices.length ?? 0) / 3
  // Together: shells whose boxes touch, and specks (under 0.5 % of the mesh) go with their neighbour.
  const options = group ? { gap: Math.max(0, Number(optValue('modeling.separateGap', 0.002)) || 0), minTriangles: Math.max(8, Math.round(triangles * 0.005)) } : {}
  const pieces = countPieces(scene, id, options)
  if (pieces < 2) return void toast.info(i18n.t(group ? 'modeling.separateOneGrouped' : 'modeling.separateOne', { name: node.name }))
  doc.execute(separateMeshNode(id, options))
  toast.success(i18n.t('modeling.separated', { n: pieces, name: node.name }))
})
registerCommand('modeling.hardSurface', () => void hardSurfaceSelection({ planeAngle: optValue('ai.hardSurfaceAngle', 12) }))
registerCommand('ai.hardSurface', () => void hardSurfaceSelection({ planeAngle: optValue('ai.hardSurfaceAngle', 12) }))
for (const op of ['union', 'difference', 'intersect'] as const) registerCommand(`modeling.${op}`, () => void runBoolean(op))
registerCommand('library.addSelection', () => void addSelectionToLibrary())
// ── UV ─────────────────────────────────────────────────────────────────────
const uvOptions = () => {
  const v = useOptionsStore.getState().values
  return { margin: Number(v['uv-textures.islandMargin'] ?? 0.01), rotate: v['uv-textures.rotateIslands'] !== false, angleLimit: Number(v['uv-textures.angleLimit'] ?? 66) }
}
registerCommand('uv-textures.smartUnwrap', () => void runMeshTask('uv.smartUnwrap', 'jobs.tasks.smartUnwrap', { options: uvOptions() }))
registerCommand('uv-textures.unwrapSeams', () => void unwrapBySeams())
registerCommand('uv-textures.seamsFromIslands', () => seamsFromUvIslands())
registerCommand('uv-textures.clearSeams', () => clearSeams())
registerCommand('uv-textures.projectFromView', () => projectSelectionFromView())
registerCommand('sculpt.loadAlpha', () => void loadBrushAlpha())
registerCommand('retopology.compare', () => void compareWithOriginal())
registerCommand('retopology.reconstruct', () => void reconstructFromPoints())
registerCommand('uv-textures.packIslands', () => void runMeshTask('uv.packIslands', 'jobs.tasks.packIslands', { options: uvOptions() }))
/** UV checker view: shows how the texture space is laid out (toggles back to the previous mode). */
let shadingBeforeUv: ShadingMode = 'lit'
registerCommand('uv-textures.preview', () => {
  const vs = useViewportStore.getState()
  if (vs.shading === 'uv') vs.setShading(shadingBeforeUv)
  else {
    shadingBeforeUv = vs.shading
    vs.setShading('uv')
  }
})

registerArgCommand('workspace', (id) => {
  if ((WORKSPACE_IDS as readonly string[]).includes(id)) useWorkspaceStore.getState().setActive(id as WorkspaceId)
})
/** Export profile (Unity, Unreal…): selects it and opens the Export workspace. */
registerArgCommand('export.profile', (id) => {
  useOptionsStore.getState().setValue('export.exportProfile', id)
  useWorkspaceStore.getState().setActive('export')
})
registerArgCommand('library.open', (id) => void openAsset(id))
registerArgCommand('library.duplicate', (id) => void duplicateAsset(id))
registerArgCommand('library.rename', (id) => void renameAsset(id))
registerArgCommand('library.delete', (id) => void deleteAsset(id))
registerCommand('library.openSelected', () => void openAssets(useLibraryStore.getState().selectedIds))
registerCommand('library.deleteSelected', () => void deleteAssets(useLibraryStore.getState().selectedIds))
registerArgCommand('library.export', (id) => void assetScene(id).then((src) => src && exportModels(src)))
registerCommand('edit.undo', () => doc().undo())
registerCommand('edit.redo', () => doc().redo())

// ── Selection ──────────────────────────────────────────────────────────────
const editing = () => useEditStore.getState().active
registerCommand('selection.all', () => (editing() ? selectAllElements() : doc().selectAll()))
registerCommand('selection.none', () => (editing() ? selectElement(null, false) : doc().clearSelection()))
registerCommand('selection.invert', () => doc().invertSelection())

// ── Objects ────────────────────────────────────────────────────────────────
registerCommand('edit.delete', () => {
  if (editing()) return deleteEditSelection()
  const { ids } = doc().selection
  if (ids.length) doc().execute(deleteNodes(ids))
})
registerCommand('edit.duplicate', () => {
  const { ids } = doc().selection
  if (ids.length) doc().execute(duplicateNodes(getScene(), ids))
})

/** Wraps a command that adds 3D content, so from Design 2D (which covers the viewport) it is shown. */
const in3d = (run: () => void) => () => {
  useWorkspaceStore.getState().revealViewport()
  run()
}

const PRIMITIVES: PrimitiveKind[] = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane']
for (const kind of PRIMITIVES) {
  const add = in3d(() => doc().execute(addPrimitive(kind, i18n.t(`tools.${kind}`))))
  registerCommand(`add.mesh.${kind}`, add) // menu Añadir
  registerCommand(`modeling.${kind}`, add) // side bar of Modeling
}

// ── Sculpt (B9) ────────────────────────────────────────────────────────────
registerCommand('sculpt.undo', () => sculptUndo())
registerCommand('sculpt.redo', () => sculptRedo())
registerCommand('animation.toggleKey', () => toggleKeyAtCurrent())
registerCommand('animation.tool.curves', () => useTimelineStore.getState().setView('curves'))
registerCommand('animation.tool.keyframe', () => useTimelineStore.getState().setView('keys'))
// Rendering (B13)
registerCommand('add.light', in3d(() => addSceneLight('point')))
registerCommand('add.camera', in3d(() => addViewCamera()))
registerCommand('render.addCamera', () => addViewCamera())
registerCommand('render.threePointLight', () => addThreePoint())
registerCommand('render.addPointLight', () => addSceneLight('point'))
registerCommand('render.addSunLight', () => addSceneLight('directional'))
registerCommand('render.addSpotLight', () => addSceneLight('spot'))
registerCommand('render.hdri', () => {
  const o = useOptionsStore.getState()
  o.setValue('render.environmentLight', !((o.values['render.environmentLight'] as boolean | undefined) ?? true))
})
registerCommand('render.renderImage', () => void renderToFile(false))
// Rigging (B11)
registerCommand('rigging.autoRig', () => autoRig())
registerCommand('rigging.addBone', () => addBone())
registerCommand('rigging.mirrorBones', () => mirrorSelectedArmature())
registerCommand('rigging.bindSkin', () => bindSelection())
registerCommand('rigging.unbindSkin', () => unbindSelection())
registerCommand('rigging.resetPose', () => resetSelectedPose())
registerCommand('rigging.addIkTarget', () => addIkTargetToSelection())
registerCommand('rigging.removeIkTarget', () => removeIkTargetFromSelection())
registerCommand('rigging.applyIk', () => applyIk())
registerCommand('rigging.weightUndo', () => weightUndo())
registerCommand('rigging.weightRedo', () => weightRedo())
registerCommand('add.armature', in3d(() => addBone()))
// Design 2D (B15)
registerCommand('design-2d.newCanvas', () => newCanvas())
registerCommand('design-2d.importImage', () => void importImage())
registerCommand('design-2d.exportPng', () => void exportCanvasImage())
registerCommand('design-2d.spriteSheet', () => void exportSpriteSheet())
registerCommand('design-2d.useAsTexture', () => useCanvasAsTexture())
registerCommand('canvas2d.undo', () => canvasUndo())
registerCommand('canvas2d.redo', () => canvasRedo())
registerCommand('render.renderTurntable', () => void renderToFile(true))
registerCommand('render.renderSpriteSheet', () => void renderSpriteSheet())
registerCommand('render.loadHdri', () => void loadEnvironmentMap())
registerCommand('render.clearHdri', () => clearEnvironmentMap())
registerCommand('paint.undo', () => paintUndo())
registerCommand('paint.redo', () => paintRedo())
registerCommand('sculpt.maskInvert', () => editSculptMask('invert'))
registerCommand('sculpt.maskClear', () => editSculptMask('clear'))
registerCommand('sculpt.polygroupsMake', makeSculptPolygroups)
registerCommand('sculpt.polygroupsClear', clearSculptPolygroups)
registerCommand('sculpt.maskPolygroup', maskSculptPolygroup)
// Brushes are read from the tool store at each dab; the command only needs to exist.
for (const brush of ['draw', 'clay', 'smooth', 'flatten', 'pinch', 'inflate', 'grab', 'mask']) {
  registerCommand(`sculpt.tool.${brush}`, () => {})
}

// ── Retopology › optimisation (B10.1) ──────────────────────────────────────
const retopo = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`retopology.${key}`] as T | undefined) ?? fallback
const decimateSettings = () => ({ preserveUv: retopo('preserveUv', true), lockBorder: retopo('lockBorder', false) })
registerCommand('retopology.decimate', () => void decimateSelection({ ratio: retopo('decimateKeep', 50) / 100, ...decimateSettings() }))
registerCommand('retopology.lods', () => void lodsForSelection(Math.round(retopo('lodLevels', 3)), retopo('lodStep', 50) / 100, decimateSettings()))

// ── Print 3D › checks and repair (B10.5 / B14.1) ──────────────────────────
registerCommand('print-3d.checkManifold', () => void analyzeSelection())
registerCommand('print-3d.runChecks', () => void runPrintChecks())
registerCommand('print-3d.checkThickness', () => void runPrintChecks())
registerCommand('print-3d.checkOverhangs', () => void runPrintChecks())
registerCommand('print-3d.autoRepair', () => void repairSelection({}))
registerCommand('print-3d.makeSolid', () => void makeSolid())
registerCommand('print-3d.scaleToSize', () => scaleToSize())
registerCommand('print-3d.hollow', () => {
  // Wall in mm → metres; three voxels across the wall keep it solid.
  const wall = Number(useOptionsStore.getState().values['print-3d.hollowThickness'] ?? 2) / 1000
  void voxelRemeshSelection(wall / 3, { shellThickness: wall, labelKey: 'history.hollow' })
})

// ── Voxel remesh (B9.6) ────────────────────────────────────────────────────
registerCommand('retopology.voxelRemesh', () => void voxelRemeshSelection(retopo('voxelSize', 0.01)))
registerCommand('sculpt.subdivide', () => void subdivideSelection())
registerCommand('sculpt.remesh', () => void voxelRemeshSelection(Number(useOptionsStore.getState().values['sculpt.voxelSize'] ?? 0.02)))

// ── Settings (gear in the activity bar, Ctrl+,) ───────────────────────────
registerCommand('app.preferences', () => useDialogStore.getState().setSettingsOpen(true))
registerCommand('app.checkUpdates', () => void checkUpdates(true))
// Help menu: documentation (opens on the active workspace's topic), shortcuts and about.
registerCommand('help.docs', () => useDialogStore.getState().openHelp('docs'))
registerCommand('help.shortcuts', () => useDialogStore.getState().openHelp('shortcuts'))
registerCommand('help.logs', () => useDialogStore.getState().openHelp('logs'))
registerCommand('app.about', () => useDialogStore.getState().openHelp('about'))
registerCommand('help.legal', () => useDialogStore.getState().openHelp('legal'))
registerCommand('help.welcome', () => useDialogStore.getState().openHelp('onboarding'))
// Help › Report a bug / Suggest a feature: opens a pre-filled GitHub issue (ADR 0028).
registerCommand('help.reportBug', () => useDialogStore.getState().openHelp('feedback', 'bug'))
registerCommand('help.requestFeature', () => useDialogStore.getState().openHelp('feedback', 'feature'))
registerCommand('layout.reset', () => resetLayout())
registerCommand('notifications.open', () => {
  const n = useNotificationStore.getState()
  n.setPanelOpen(!n.panelOpen)
})
registerCommand('view.commandPalette', () => {
  const d = useDialogStore.getState()
  d.setPaletteOpen(!d.paletteOpen)
})

// ── UV & textures › bake (B7.3) ───────────────────────────────────────────
registerCommand('uv-textures.bakeMaps', () => void bakeSelection())
registerCommand('uv-textures.bakeCurvature', () => void bakeCurvatureMap())
registerCommand('animation.aiAnimation', generateArmatureMotion)
registerCommand('animation.importMocap', () => void importMocap())
registerCommand('animation.videoMotion', () => void importVideoMotion())
registerCommand('retopology.quadRemesh', () => void quadRemeshSelection())
