import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { FormaxApi } from '../../shared/types/formax-api'

// Sandboxed preloads cannot require local modules, so channel names are inlined.
// Keep them in sync with shared/ipc/channels.ts.
const api: FormaxApi = {
  platform: process.platform,
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizedChange: (callback) => {
      const listener = (_event: IpcRendererEvent, maximized: boolean) => callback(maximized)
      ipcRenderer.on('window:maximized-changed', listener)
      return () => ipcRenderer.removeListener('window:maximized-changed', listener)
    },
  },
}

contextBridge.exposeInMainWorld('formax', api)
