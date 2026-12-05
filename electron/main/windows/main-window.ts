import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { IpcChannels } from '../../../shared/ipc/channels'
import path from 'node:path'
import { APP_USER_MODEL_ID } from '../app/app-id'

const DEV_URL = 'http://localhost:3000'

/** App icon: project resources/ in development, packaged resources/ (extraResources) in production. */
function iconPath(): string {
  const base = app.isPackaged ? path.join(process.resourcesPath, 'resources') : path.join(app.getAppPath(), 'resources')
  return path.join(base, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png')
}

export function createMainWindow(isDev: boolean): BrowserWindow {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#0e0f12',
    title: 'ForMax',
    icon: iconPath(),
    // Custom title bar: no native frame on Windows/Linux, native traffic lights on macOS.
    frame: process.platform === 'darwin',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  // Windows takes the taskbar icon of an AppUserModelId from its Start menu shortcut, or else from
  // the executable (electron.exe in development, so the Electron logo): name our icon for this
  // window explicitly. The installed app has both anyway.
  if (process.platform === 'win32') {
    // Electron only uses the relaunch name together with the command.
    const relaunchCommand = app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"`
    win.setAppDetails({ appId: APP_USER_MODEL_ID, appIconPath: iconPath(), appIconIndex: 0, relaunchCommand, relaunchDisplayName: 'ForMax' })
  }

  // Always start maximized.
  win.once('ready-to-show', () => {
    win.maximize()
    win.show()
  })

  // Closing asks the renderer first (unsaved changes); it answers with window:confirm-close.
  let closeConfirmed = false
  win.on('close', (event) => {
    if (closeConfirmed || win.webContents.isCrashed()) return
    event.preventDefault()
    win.webContents.send(IpcChannels.windowCloseRequested)
  })
  const onConfirm = (e: Electron.IpcMainEvent) => {
    if (e.sender !== win.webContents) return
    closeConfirmed = true
    win.close()
  }
  ipcMain.on(IpcChannels.windowConfirmClose, onConfirm)
  win.on('closed', () => ipcMain.removeListener(IpcChannels.windowConfirmClose, onConfirm))

  const sendMaximized = () => win.webContents.send(IpcChannels.windowMaximizedChanged, win.isMaximized())
  win.on('maximize', sendMaximized)
  win.on('unmaximize', sendMaximized)

  // External links open in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev) {
    // DevTools are not opened automatically; use Ctrl+Shift+I (F12 on some setups) when needed.
    void win.loadURL(DEV_URL)
  } else {
    void win.loadURL('app://formax/')
  }

  return win
}
