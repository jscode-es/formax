import { app, BrowserWindow, ipcMain } from 'electron'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { AppInfo } from '../../../shared/types/formax-api'
import { registerAgentHandlers } from './agent'
import { registerAiHandlers } from './ai'
import { registerFsHandlers } from './fs'
import { registerLlmHandlers } from './llm'
import { detectHardware } from '../system/hardware'
import { systemStats } from '../system/monitor'
import { cancelUpdateDownload, checkForUpdate, downloadUpdate, openDownloadedUpdate } from '../services/update-check'
import { registerPluginHandlers } from '../plugins/plugins'
import { registerQuadRemeshHandlers } from '../tools/quad-remesh'
import { compressGlbDraco } from '../services/draco'

export function registerIpcHandlers(): void {
  registerFsHandlers()
  registerAiHandlers()
  registerAgentHandlers()
  registerLlmHandlers()
  registerPluginHandlers()
  registerQuadRemeshHandlers()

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

  ipcMain.handle(IpcChannels.exportDraco, (_e, raw: unknown) => {
    if (!(raw instanceof Uint8Array) || raw.byteLength > 2 * 1024 * 1024 * 1024) throw new Error('Invalid GLB')
    return compressGlbDraco(raw)
  })
  ipcMain.handle(IpcChannels.appGetHardware, () => detectHardware())
  ipcMain.handle(IpcChannels.appSystemStats, () => systemStats())
  ipcMain.handle(IpcChannels.appCheckUpdate, (_e, auto: unknown) => checkForUpdate(auto === true))
  ipcMain.handle(IpcChannels.appDownloadUpdate, (e) => downloadUpdate((p) => !e.sender.isDestroyed() && e.sender.send(IpcChannels.appUpdateProgress, p)))
  ipcMain.on(IpcChannels.appCancelUpdateDownload, () => cancelUpdateDownload())
  ipcMain.handle(IpcChannels.appShowUpdateFile, () => openDownloadedUpdate())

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
