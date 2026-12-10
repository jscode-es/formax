import { contextBridge, ipcRenderer, webFrame, type IpcRendererEvent } from 'electron'
import type { AiProgress } from '../../shared/types/ai'
import type { GenerationEvent } from '../../shared/ai/engine-protocol'
import type { AgentEvent, AgentToolRequest } from '../../shared/types/agent'
import type { ModelInstallProgress } from '../../shared/types/ai-models'
import type { FormaxApi } from '../../shared/types/formax-api'
import type { LlmProgress } from '../../shared/types/llm'
import type { LogEntry } from '../../shared/logging/log-entry'
import type { TransferProgress } from '../../shared/cdn/transfer'

// Sandboxed preloads cannot require local modules, so channel names are inlined.
// Keep them in sync with shared/ipc/channels.ts.
const api: FormaxApi = {
  platform: process.platform,
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
    getPaths: () => ipcRenderer.invoke('app:get-paths'),
    getHardware: () => ipcRenderer.invoke('app:get-hardware'),
    systemStats: () => ipcRenderer.invoke('app:system-stats'),
    checkUpdate: (auto) => ipcRenderer.invoke('app:check-update', auto === true),
    downloadUpdate: () => ipcRenderer.invoke('app:download-update'),
    cancelUpdateDownload: () => ipcRenderer.send('app:cancel-update-download'),
    openDownloadedUpdate: () => ipcRenderer.invoke('app:show-update-file'),
    onUpdateProgress: (callback) => {
      const listener = (_e: IpcRendererEvent, p: TransferProgress) => callback(p)
      ipcRenderer.on('app:update-progress', listener)
      return () => ipcRenderer.removeListener('app:update-progress', listener)
    },
  },
  log: {
    write: (entries) => ipcRenderer.send('log:write', entries),
    onEntries: (callback) => {
      const listener = (_e: IpcRendererEvent, entries: LogEntry[]) => callback(entries)
      ipcRenderer.on('log:entries', listener)
      return () => ipcRenderer.removeListener('log:entries', listener)
    },
    sessions: () => ipcRenderer.invoke('log:sessions'),
    read: (name) => ipcRenderer.invoke('log:read', name),
    openFolder: () => ipcRenderer.invoke('log:open-folder'),
    deleteOld: () => ipcRenderer.invoke('log:delete-old'),
    configure: (limits) => ipcRenderer.send('log:configure', limits),
  },
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
    openFolder: () => ipcRenderer.invoke('plugins:open-folder'),
    catalog: () => ipcRenderer.invoke('plugins:catalog'),
    install: (id) => ipcRenderer.invoke('plugins:install', id),
    uninstall: (id) => ipcRenderer.invoke('plugins:uninstall', id),
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
    close: () => ipcRenderer.send('window:close'),
    // Interface size: native page zoom keeps pointer maths (viewport, UV editor) correct, unlike CSS zoom.
    setZoom: (factor) => webFrame.setZoomFactor(Math.min(2, Math.max(0.5, Number(factor) || 1))),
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
  llm: {
    status: () => ipcRenderer.invoke('llm:status'),
    ensure: () => ipcRenderer.invoke('llm:ensure'),
    cancel: () => ipcRenderer.send('llm:cancel'),
    onProgress: (callback) => {
      const listener = (_e: IpcRendererEvent, p: LlmProgress) => callback(p)
      ipcRenderer.on('llm:progress', listener)
      return () => ipcRenderer.removeListener('llm:progress', listener)
    },
    chat: (request) => ipcRenderer.invoke('llm:chat', request),
    remove: () => ipcRenderer.invoke('llm:remove'),
    select: (choice) => ipcRenderer.invoke('llm:select', choice),
  },
  exporter: {
    compressDraco: (glb) => ipcRenderer.invoke('export:draco', glb),
  },
  quadRemesh: {
    status: () => ipcRenderer.invoke('quad-remesh:status'),
    install: () => ipcRenderer.invoke('quad-remesh:install'),
    cancel: () => ipcRenderer.send('quad-remesh:cancel'),
    onProgress: (callback) => {
      const listener = (_e: IpcRendererEvent, p: number | null) => callback(p)
      ipcRenderer.on('quad-remesh:progress', listener)
      return () => ipcRenderer.removeListener('quad-remesh:progress', listener)
    },
    run: (obj, options) => ipcRenderer.invoke('quad-remesh:run', { obj, ...options }),
  },
  fs: {
    showOpenDialog: (options) => ipcRenderer.invoke('fs:open-dialog', options),
    showSaveDialog: (options) => ipcRenderer.invoke('fs:save-dialog', options),
    readFile: (path) => ipcRenderer.invoke('fs:read-file', path),
    readFileIfExists: (path) => ipcRenderer.invoke('fs:read-file-optional', path),
    writeFile: (path, data) => ipcRenderer.invoke('fs:write-file', path, data),
    deleteFile: (path) => ipcRenderer.invoke('fs:delete', path),
    listDirs: (path) => ipcRenderer.invoke('fs:list-dir', path),
  },
  ai: {
    models: {
      list: () => ipcRenderer.invoke('ai-models:list'),
      install: (id) => ipcRenderer.invoke('ai-models:install', id),
      cancel: (id, discard) => ipcRenderer.send('ai-models:cancel', id, discard === true),
      required: () => ipcRenderer.invoke('ai-models:required'),
      remove: (id) => ipcRenderer.invoke('ai-models:remove', id),
      stop: (id) => ipcRenderer.send('ai-models:stop', id),
      onProgress: (callback) => {
        const listener = (_e: IpcRendererEvent, p: ModelInstallProgress) => callback(p)
        ipcRenderer.on('ai-models:progress', listener)
        return () => ipcRenderer.removeListener('ai-models:progress', listener)
      },
    },
    generate: (request) => ipcRenderer.invoke('ai:generate', request),
    texture: (request) => ipcRenderer.invoke('ai:texture', request),
    image: (request) => ipcRenderer.invoke('ai:image', request),
    pose: (request) => ipcRenderer.invoke('ai:pose', request),
    parts: (request) => ipcRenderer.invoke('ai:parts', request),
    motion: (request) => ipcRenderer.invoke('ai:motion', request),
    cancel: (jobId) => ipcRenderer.send('ai:cancel', jobId),
    keys: {
      status: () => ipcRenderer.invoke('ai-keys:status'),
      set: (provider, key) => ipcRenderer.invoke('ai-keys:set', provider, key),
      clear: (provider) => ipcRenderer.invoke('ai-keys:clear', provider),
    },
    onProgress: (callback) => {
      const listener = (_e: IpcRendererEvent, p: AiProgress) => callback(p)
      ipcRenderer.on('ai:progress', listener)
      return () => ipcRenderer.removeListener('ai:progress', listener)
    },
    onEvent: (callback) => {
      const listener = (_e: IpcRendererEvent, ev: GenerationEvent) => callback(ev)
      ipcRenderer.on('ai:event', listener)
      return () => ipcRenderer.removeListener('ai:event', listener)
    },
  },
  agent: {
    list: () => ipcRenderer.invoke('agent:list'),
    run: (request) => ipcRenderer.invoke('agent:run', request),
    cancel: (sessionId) => ipcRenderer.send('agent:cancel', sessionId),
    onEvent: (callback) => {
      const listener = (_e: IpcRendererEvent, ev: AgentEvent) => callback(ev)
      ipcRenderer.on('agent:event', listener)
      return () => ipcRenderer.removeListener('agent:event', listener)
    },
    onToolCall: (callback) => {
      const listener = (_e: IpcRendererEvent, req: AgentToolRequest) => callback(req)
      ipcRenderer.on('agent:tool-call', listener)
      return () => ipcRenderer.removeListener('agent:tool-call', listener)
    },
    respondTool: (response) => ipcRenderer.send('agent:tool-result', response),
  },
  recent: {
    list: () => ipcRenderer.invoke('recent:list'),
    add: (path) => ipcRenderer.invoke('recent:add', path),
    clear: () => ipcRenderer.invoke('recent:clear'),
  },
}

contextBridge.exposeInMainWorld('formax', api)
