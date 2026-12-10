import type { LogEntry } from '../logging/log-entry'
import type { UpdateInfo } from '../update/version'
import type { TransferProgress } from '../cdn/transfer'
import type { PluginScan } from './plugin'
import type { CatalogResult } from './plugin-catalog'
import type { GenerationEvent } from '../ai/engine-protocol'
import type { HardwareProfile } from './system'
import type { SystemStats } from '../system/stats'
import type { AgentEvent, AgentInfo, AgentRunRequest, AgentToolRequest, AgentToolResponse } from './agent'
import type { LlmChoice } from '../ai/llm-catalog'
import type { LlmChatRequest, LlmChatResponse, LlmProgress, LlmStatus } from './llm'
import type { QuadRemeshOptions, QuadRemeshStatus } from './quad-remesh'

export interface AppInfo {
  name: string
  version: string
  platform: NodeJS.Platform | string
  versions: { electron: string; chrome: string; node: string }
}

import type { AiGenerateRequest, AiImageRequest, AiMotionRequest, AiPartsRequest, AiPoseRequest, AiProgress, AiTextureRequest, RemoteAiProviderId } from './ai'
import type { ManagedModelEntry, ManagedModelId, ModelInstallProgress, RequiredModelInfo } from './ai-models'

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface OpenDialogOptions {
  title?: string
  filters?: FileFilter[]
  multiple?: boolean
  /** Pick a folder instead of files: the app may then write files inside it (AI › Compare settings). */
  directory?: boolean
}

export interface SaveDialogOptions {
  title?: string
  defaultPath?: string
  filters?: FileFilter[]
  /** Extensions of files the app may also write next to the chosen file, with its name. */
  companions?: string[]
}

export interface AppPaths {
  /** App data folder (library, settings…). */
  userData: string
}

/** A session of the activity log (one file per app start). */
export interface LogSessionInfo {
  name: string
  startedAt: number
  bytes: number
  current: boolean
}

export interface RecentProject {
  path: string
  name: string
  openedAt: string
}

/** API exposed to the renderer through the preload script as `window.formax`. */
export interface FormaxApi {
  platform: NodeJS.Platform | string
  app: {
    getInfo: () => Promise<AppInfo>
    getPaths: () => Promise<AppPaths>
    /** Detected OS, CPU, RAM, free disk and GPUs (any vendor). */
    getHardware: () => Promise<HardwareProfile>
    /** Live CPU, RAM, GPU and disk use (Settings › Performance); call about once a second. */
    systemStats: () => Promise<SystemStats>
    /** Latest published version vs this one (reads the CDN; `auto` = startup check, at most once every 24 h). */
    checkUpdate: (auto?: boolean) => Promise<UpdateInfo>
    /** Downloads the installer for this platform to the Downloads folder, verifies it and resolves with its path. */
    downloadUpdate: () => Promise<string>
    cancelUpdateDownload: () => void
    /** Opens the verified installer (or shows it in its folder on Linux). false: nothing downloaded. */
    openDownloadedUpdate: () => Promise<boolean>
    onUpdateProgress: (callback: (progress: TransferProgress) => void) => () => void
  }
  /** Activity log (Help › Activity log, ADR 0027). */
  log: {
    /** Sends the renderer's entries (batched by src/lib/logging). */
    write: (entries: LogEntry[]) => void
    /** New entries of the current session, as they happen. */
    onEntries: (callback: (entries: LogEntry[]) => void) => () => void
    sessions: () => Promise<LogSessionInfo[]>
    /** Entries of a session (the newest ones, up to the view limit); no name = current session. */
    read: (name?: string) => Promise<LogEntry[]>
    openFolder: () => Promise<void>
    /** Deletes every session but the current one; returns how many. */
    deleteOld: () => Promise<number>
    configure: (limits: { keepSessions: number; maxSessionMb: number }) => void
  }
  /** Plugins (B17.1): manifests and scripts found; the renderer runs them in workers. */
  plugins: {
    list: () => Promise<PluginScan>
    openFolder: () => Promise<void>
    /** The online catalog (ADR 0021); offline it comes back with an error and no plugins. */
    catalog: () => Promise<CatalogResult>
    /** Downloads, checks and installs (or updates) a catalog plugin by id. */
    install: (id: string) => Promise<void>
    /** Removes a plugin the user installed. */
    uninstall: (id: string) => Promise<void>
  }
  /** Export helpers that need Node (Draco encoder). */
  exporter: {
    /** GLB in, Draco-compressed GLB out (KHR_draco_mesh_compression). */
    compressDraco: (glb: Uint8Array) => Promise<Uint8Array>
  }
  /** Managed quad remesher (Instant Meshes, downloaded on demand). */
  quadRemesh: {
    status: () => Promise<QuadRemeshStatus>
    install: () => Promise<QuadRemeshStatus>
    cancel: () => void
    onProgress: (callback: (p: number | null) => void) => () => void
    /** OBJ in, remeshed OBJ out. */
    run: (obj: Uint8Array, options: QuadRemeshOptions) => Promise<Uint8Array>
  }
  window: {
    minimize: () => void
    toggleMaximize: () => void
    close: () => void
    /** Interface size (page zoom factor, 0.5–2). */
    setZoom: (factor: number) => void
    isMaximized: () => Promise<boolean>
    /** Returns an unsubscribe function. */
    onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
    /** The user tried to close the window; the renderer decides (unsaved changes) and calls confirmClose. */
    onCloseRequested: (callback: () => void) => () => void
    confirmClose: () => void
  }
  /**
   * File access. Only paths the user picked in a dialog (or recent projects) and the
   * app data folder can be read or written — enforced in the main process.
   */
  /** Local language model for the assistant (llama.cpp, downloaded on demand). */
  llm: {
    status: () => Promise<LlmStatus>
    /** Downloads what is missing; progress through onProgress. */
    ensure: () => Promise<void>
    cancel: () => void
    onProgress: (callback: (p: LlmProgress) => void) => () => void
    chat: (request: LlmChatRequest) => Promise<LlmChatResponse>
    remove: () => Promise<void>
    /** Model tier from Settings › AI ('auto' = the one that fits this machine, ADR 0044). */
    select: (choice: LlmChoice) => Promise<void>
  }
  fs: {
    showOpenDialog: (options: OpenDialogOptions) => Promise<string[]>
    showSaveDialog: (options: SaveDialogOptions) => Promise<string | null>
    readFile: (path: string) => Promise<Uint8Array>
    /** Like readFile, but null when the file does not exist (no error). */
    readFileIfExists: (path: string) => Promise<Uint8Array | null>
    writeFile: (path: string, data: Uint8Array) => Promise<void>
    /** Deletes a file inside the app data folder only. */
    deleteFile: (path: string) => Promise<void>
    /** Folders inside a folder of the app data folder (empty when it does not exist). */
    listDirs: (path: string) => Promise<string[]>
  }
  /** Local AI: models downloaded and run by the app (Hunyuan3D-2, TRELLIS). */
  ai: {
    models: {
      list: () => Promise<ManagedModelEntry[]>
      install: (id: ManagedModelId) => Promise<void>
      /** Stops an install; partial downloads are kept to continue later unless `discard` is true. */
      cancel: (id: ManagedModelId, discard?: boolean) => void
      /** Required models (CDN manifest) that are missing or outdated on this machine. */
      required: () => Promise<RequiredModelInfo[]>
      remove: (id: ManagedModelId) => Promise<void>
      stop: (id: ManagedModelId) => void
      onProgress: (callback: (progress: ModelInstallProgress) => void) => () => void
    }
    /** Starts the model engine if needed and resolves with the generated GLB. */
    generate: (request: AiGenerateRequest) => Promise<Uint8Array>
    /** Textures an existing mesh (GLB) and resolves with the textured GLB. */
    texture: (request: AiTextureRequest) => Promise<Uint8Array>
    /** PNG drawn from the description by the local Hunyuan3D-2 engine. */
    image: (request: AiImageRequest) => Promise<Uint8Array>
    /** JSON (UTF-8) of the actor's joints per frame: { fps, frames: { joint: [x, y, z] }[] }. */
    pose: (request: AiPoseRequest) => Promise<Uint8Array>
    /**
     * Parts with AI: "segment" → JSON { labels: number[] } (one part per triangle, -1 = none);
     * "complete" → GLB with one mesh per part.
     */
    parts: (request: AiPartsRequest) => Promise<Uint8Array>
    /** JSON (UTF-8) of SMPL-H joints per frame: { fps, joints, keypoints: number[][][] } (metres, Y up, facing +Z). */
    motion: (request: AiMotionRequest) => Promise<Uint8Array>
    cancel: (jobId: string) => void
    /** API keys of the optional cloud services: encrypted in the main process, never readable here. */
    keys: {
      status: () => Promise<{ keychain: boolean; configured: RemoteAiProviderId[] }>
      set: (provider: RemoteAiProviderId, key: string) => Promise<void>
      clear: (provider: RemoteAiProviderId) => Promise<void>
    }
    onProgress: (callback: (progress: AiProgress) => void) => () => void
    /** Stages and intermediate geometry while generating (only what the model really reports). */
    onEvent: (callback: (event: GenerationEvent) => void) => () => void
  }
  /** AI agent CLIs (Claude Code, Copilot CLI) editing the scene through ForMax's MCP tools. */
  agent: {
    list: () => Promise<AgentInfo[]>
    /** Resolves when the session has started; progress arrives through onEvent. */
    run: (request: AgentRunRequest) => Promise<void>
    cancel: (sessionId: string) => void
    onEvent: (callback: (event: AgentEvent) => void) => () => void
    /** The renderer executes the tools the agent calls. */
    onToolCall: (callback: (request: AgentToolRequest) => void) => () => void
    respondTool: (response: AgentToolResponse) => void
  }
  recent: {
    list: () => Promise<RecentProject[]>
    add: (path: string) => Promise<void>
    clear: () => Promise<void>
  }
}
