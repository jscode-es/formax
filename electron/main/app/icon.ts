import { app } from 'electron'
import path from 'node:path'

/** Folder with the app icons: project resources/ in development, packaged resources/ (extraResources) in production. */
function iconsDir(): string {
  const base = app.isPackaged ? path.join(process.resourcesPath, 'resources') : path.join(app.getAppPath(), 'resources')
  return path.join(base, 'icons')
}

/** Window icon: .ico on Windows (several sizes for the taskbar and Alt+Tab), .png elsewhere. */
export function appIconPath(): string {
  return path.join(iconsDir(), process.platform === 'win32' ? 'icon.ico' : 'icon.png')
}

/** PNG of the icon, for places that only take images (Windows AppUserModelId registration). */
export function appIconPngPath(): string {
  return path.join(iconsDir(), 'icon.png')
}
