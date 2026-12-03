/** IPC channel names shared by the main process, preload and renderer. */
export const IpcChannels = {
  appGetInfo: 'app:get-info',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowMaximizedChanged: 'window:maximized-changed',
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]
