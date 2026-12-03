export interface AppInfo {
  name: string
  version: string
  platform: NodeJS.Platform | string
  versions: { electron: string; chrome: string; node: string }
}

/** API exposed to the renderer through the preload script as `window.formax`. */
export interface FormaxApi {
  platform: NodeJS.Platform | string
  app: {
    getInfo: () => Promise<AppInfo>
  }
  window: {
    minimize: () => void
    toggleMaximize: () => void
    close: () => void
    isMaximized: () => Promise<boolean>
    /** Returns an unsubscribe function. */
    onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
  }
}
