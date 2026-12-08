export type MenuEntry =
  | { type: 'item'; labelKey: string; command: string; shortcut?: string }
  | { type: 'separator' }
  /** Submenu filled at runtime with recent projects. */
  | { type: 'recent'; labelKey: string }

export interface MenuDefinition {
  id: string
  labelKey: string
  entries: MenuEntry[]
}

const item = (labelKey: string, command: string, shortcut?: string): MenuEntry => ({ type: 'item', labelKey, command, shortcut })
const sep: MenuEntry = { type: 'separator' }

export const MENUS: MenuDefinition[] = [
  {
    id: 'file',
    labelKey: 'menu.file',
    entries: [
      item('menu.newProject', 'project.new', 'Ctrl+N'),
      item('menu.openProject', 'project.open', 'Ctrl+O'),
      { type: 'recent', labelKey: 'menu.openRecent' },
      sep,
      item('menu.save', 'project.save', 'Ctrl+S'),
      item('menu.saveAs', 'project.saveAs', 'Ctrl+Shift+S'),
      item('menu.versions', 'project.versions'),
      item('menu.exportPack', 'project.exportPack'),
      sep,
      item('menu.import', 'io.import', 'Ctrl+I'),
      item('menu.export', 'io.export', 'Ctrl+E'),
      sep,
      item('menu.preferences', 'app.preferences', 'Ctrl+,'),
      sep,
      item('menu.quit', 'app.quit', 'Alt+F4'),
    ],
  },
  {
    id: 'edit',
    labelKey: 'menu.edit',
    entries: [
      item('menu.undo', 'edit.undo', 'Ctrl+Z'),
      item('menu.redo', 'edit.redo', 'Ctrl+Y'),
      item('menu.history', 'edit.history', 'Ctrl+H'),
      sep,
      item('menu.cut', 'edit.cut', 'Ctrl+X'),
      item('menu.copy', 'edit.copy', 'Ctrl+C'),
      item('menu.paste', 'edit.paste', 'Ctrl+V'),
      item('menu.duplicate', 'edit.duplicate', 'Shift+D'),
      item('menu.delete', 'edit.delete', 'Supr'),
    ],
  },
  {
    id: 'selection',
    labelKey: 'menu.selection',
    entries: [
      item('menu.selectAll', 'selection.all', 'Ctrl+A'),
      item('menu.deselect', 'selection.none', 'Alt+A'),
      item('menu.invertSelection', 'selection.invert', 'Ctrl+Shift+I'),
      sep,
      item('menu.vertexMode', 'selection.mode.vertex', '1'),
      item('menu.edgeMode', 'selection.mode.edge', '2'),
      item('menu.faceMode', 'selection.mode.face', '3'),
      item('menu.objectMode', 'selection.mode.object', '4'),
    ],
  },
  {
    id: 'view',
    labelKey: 'menu.view',
    entries: [
      item('menu.commandPalette', 'view.commandPalette', 'Ctrl+Shift+P'),
      sep,
      item('menu.toggleLeftPanel', 'view.toggleLeftPanel', 'Ctrl+B'),
      item('menu.toggleBottomPanel', 'view.toggleBottomPanel', 'Ctrl+J'),
      item('menu.toggleRightPanel', 'view.toggleRightPanel', 'Ctrl+Alt+B'),
      sep,
      item('menu.frameSelection', 'view.frameSelection', 'F'),
      item('menu.viewFront', 'view.front', 'Num 1'),
      item('menu.viewRight', 'view.right', 'Num 3'),
      item('menu.viewTop', 'view.top', 'Num 7'),
      item('menu.toggleProjection', 'view.toggleProjection', 'Num 5'),
      item('menu.toggleXray', 'view.toggleXray', 'Alt+Z'),
      sep,
      item('menu.fullscreen', 'view.fullscreen', 'F11'),
    ],
  },
  {
    id: 'add',
    labelKey: 'menu.add',
    entries: [
      item('menu.addCube', 'add.mesh.cube'),
      item('menu.addSphere', 'add.mesh.sphere'),
      item('menu.addCylinder', 'add.mesh.cylinder'),
      item('menu.addCone', 'add.mesh.cone'),
      item('menu.addTorus', 'add.mesh.torus'),
      item('menu.addPlane', 'add.mesh.plane'),
      sep,
      item('menu.addLight', 'add.light'),
      item('menu.addCamera', 'add.camera'),
      item('menu.addArmature', 'add.armature'),
    ],
  },
  {
    id: 'ai',
    labelKey: 'menu.ai',
    entries: [
      item('menu.aiFromText', 'ai.generate.text'),
      item('menu.aiFromImage', 'ai.generate.image'),
      item('menu.aiFromMultiview', 'ai.generate.multiview'),
      sep,
      item('menu.aiAssistant', 'ai.toggleAssistant', 'Ctrl+Shift+A'),
      item('menu.aiModels', 'ai.models'),
    ],
  },
  {
    id: 'window',
    labelKey: 'menu.window',
    entries: [
      item('menu.resetLayout', 'layout.reset'),
      sep,
      item('menu.assetLibrary', 'view.library', 'Ctrl+Shift+L'),
      item('menu.jobQueue', 'jobs.open'),
      item('menu.plugins', 'plugins.open'),
    ],
  },
  {
    id: 'help',
    labelKey: 'menu.help',
    entries: [
      item('menu.docs', 'help.docs', 'F1'),
      item('menu.shortcuts', 'help.shortcuts'),
      item('menu.logs', 'help.logs'),
      item('menu.welcome', 'help.welcome'),
      sep,
      item('menu.reportBug', 'help.reportBug'),
      item('menu.requestFeature', 'help.requestFeature'),
      sep,
      item('menu.checkUpdates', 'app.checkUpdates'),
      item('menu.legal', 'help.legal'),
      item('menu.about', 'app.about'),
    ],
  },
]
