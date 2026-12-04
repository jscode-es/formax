import { app, BrowserWindow, ipcMain } from 'electron'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { AppInfo } from '../../../shared/types/formax-api'
import { registerAgentHandlers } from './agent'
import { registerAiHandlers } from './ai'
import { registerFsHandlers } from './fs'
import { registerLlmHandlers } from './llm'
import { detectHardware } from '../system/hardware'
import { checkForUpdate } from '../services/update-check'
import { registerPluginHandlers } from '../plugins/plugins'

export function registerIpcHandlers(): void {
  registerFsHandlers()
  registerAiHandlers()
  registerAgentHandlers()
  registerLlmHandlers()
  registerPluginHandlers()

  ipcMain.handle(IpcChannels.appGetInfo, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    versions: {
      electron: process.versions.electron ?? '',
      chrome: process.versions.chrome ?? '',
      node: process.versions.node,
    },
  }))

  ipcMain.handle(IpcChannels.appGetHardware, () => detectHardware())
  ipcMain.handle(IpcChannels.appCheckUpdate, () => checkForUpdate())

  ipcMain.on(IpcChannels.windowMinimize, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.on(IpcChannels.windowToggleMaximize, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on(IpcChannels.windowClose, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })
  ipcMain.handle(IpcChannels.windowIsMaximized, (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false
  })
}
