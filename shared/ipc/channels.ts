/** IPC channel names shared by the main process, preload and renderer. */
export const IpcChannels = {
  appGetInfo: 'app:get-info',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowMaximizedChanged: 'window:maximized-changed',
  fsOpenDialog: 'fs:open-dialog',
  fsSaveDialog: 'fs:save-dialog',
  fsReadFile: 'fs:read-file',
  fsWriteFile: 'fs:write-file',
  fsDelete: 'fs:delete',
  appGetPaths: 'app:get-paths',
  appGetHardware: 'app:get-hardware',
  aiModelsList: 'ai-models:list',
  aiModelsInstall: 'ai-models:install',
  aiModelsCancel: 'ai-models:cancel',
  aiModelsRemove: 'ai-models:remove',
  aiModelsStop: 'ai-models:stop',
  aiModelsProgress: 'ai-models:progress',
  aiGenerate: 'ai:generate',
  aiCancel: 'ai:cancel',
  aiProgress: 'ai:progress',
  /** Structured generation events (stages with real progress, intermediate points). */
  aiEvent: 'ai:event',
  recentList: 'recent:list',
  recentAdd: 'recent:add',
  recentClear: 'recent:clear',
  windowCloseRequested: 'window:close-requested',
  windowConfirmClose: 'window:confirm-close',
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]
