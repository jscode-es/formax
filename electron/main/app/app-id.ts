import { app } from 'electron'

/**
 * Windows AppUserModelId (ADR 0013): taskbar grouping, notifications and the jump list. Same as
 * electron-builder's appId for the installed app. Development gets its own id: it does not group
 * with an installed ForMax, and Windows (which caches the taskbar icon per id) does not reuse an
 * icon it cached for electron.exe.
 */
export const APP_USER_MODEL_ID = app.isPackaged ? 'app.formax3d.desktop' : 'app.formax3d.desktop.dev'
