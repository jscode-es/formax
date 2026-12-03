import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AiProgress } from '../../shared/types/ai'
import type { FormaxApi } from '../../shared/types/formax-api'

// Sandboxed preloads cannot require local modules, so channel names are inlined.
// Keep them in sync with shared/ipc/channels.ts.
const api: FormaxApi = {
  platform: process.platform,
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
    getPaths: () => ipcRenderer.invoke('app:get-paths'),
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
    onCloseRequested: (callback) => {
      const listener = () => callback()
      ipcRenderer.on('window:close-requested', listener)
      return () => ipcRenderer.removeListener('window:close-requested', listener)
    },
    confirmClose: () => ipcRenderer.send('window:confirm-close'),
  },
  fs: {
    showOpenDialog: (options) => ipcRenderer.invoke('fs:open-dialog', options),
    showSaveDialog: (options) => ipcRenderer.invoke('fs:save-dialog', options),
    readFile: (path) => ipcRenderer.invoke('fs:read-file', path),
    writeFile: (path, data) => ipcRenderer.invoke('fs:write-file', path, data),
    deleteFile: (path) => ipcRenderer.invoke('fs:delete', path),
  },
  ai: {
    health: (provider, baseUrl) => ipcRenderer.invoke('ai:health', provider, baseUrl),
    generate: (request) => ipcRenderer.invoke('ai:generate', request),
    cancel: (jobId) => ipcRenderer.send('ai:cancel', jobId),
    onProgress: (callback) => {
      const listener = (_e: IpcRendererEvent, p: AiProgress) => callback(p)
      ipcRenderer.on('ai:progress', listener)
      return () => ipcRenderer.removeListener('ai:progress', listener)
    },
  },
  recent: {
    list: () => ipcRenderer.invoke('recent:list'),
    add: (path) => ipcRenderer.invoke('recent:add', path),
    clear: () => ipcRenderer.invoke('recent:clear'),
  },
}

contextBridge.exposeInMainWorld('formax', api)
