import { app, BrowserWindow, session } from 'electron'
import path from 'node:path'
import { registerIpcHandlers } from './ipc'
import { registerAppProtocol, registerSchemePrivileges } from './protocol'
import { createMainWindow } from './windows/main-window'
import { APP_USER_MODEL_ID } from './app/app-id'
import { registerDevAppUserModelId } from './app/register-app-id'
import { initAppLog } from './logging/app-log'
import { stopMonitor } from './system/monitor'
import { initSentry } from './monitoring/sentry'
import { contentSecurityPolicy, isPermissionAllowed } from './security/policy'

const isDev = !app.isPackaged && process.env.NODE_ENV === 'development'

// Before registerSchemePrivileges: Sentry needs its own privileged scheme (ADR 0029).
initSentry(isDev)
registerSchemePrivileges()
// First of all, so every later message (and crash) of this run ends up in the activity log.
initAppLog()

// Windows: own taskbar identity/icon instead of being grouped as "Electron".
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID)

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

app.on('second-instance', () => {
  const [win] = BrowserWindow.getAllWindows()
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

void app.whenReady().then(async () => {
  // Before the first window, so Windows already knows our icon when the taskbar button appears.
  await registerDevAppUserModelId()
  if (!isDev) {
    registerAppProtocol(path.join(app.getAppPath(), 'out'))
  } else {
    // Development: never reuse cached responses of the Next dev server. A reload (Ctrl+R) could
    // otherwise start a web worker from a cached entry chunk that still points at old code.
    session.defaultSession.webRequest.onHeadersReceived({ urls: ['http://localhost:*/*', 'http://127.0.0.1:*/*'] }, (details, callback) => {
      const headers = Object.fromEntries(Object.entries(details.responseHeaders ?? {}).filter(([k]) => !['cache-control', 'content-security-policy'].includes(k.toLowerCase())))
      // The same policy as the packaged app, plus what the dev server needs (ADR 0042).
      const responseHeaders: Record<string, string | string[]> = { ...headers, 'Cache-Control': ['no-store'] }
      if (details.resourceType === 'mainFrame') responseHeaders['Content-Security-Policy'] = [contentSecurityPolicy(true, new URL(details.url).origin)]
      callback({ responseHeaders })
    })
  }
  // Only the browser permissions the app uses (clipboard, notifications, full screen…); camera,
  // microphone, location, USB and the rest are refused without asking (ADR 0042).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(isPermissionAllowed(permission)))
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => isPermissionAllowed(permission))
  registerIpcHandlers()
  createMainWindow(isDev)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(isDev)
  })
})

// The live monitor's samplers (nvidia-smi, disk counters) never outlive the app.
app.on('will-quit', () => stopMonitor())

// Development: scripts/dev-electron.mjs asks for a clean quit (engines and servers stop) before it
// restarts the app on a main-process change.
if (!app.isPackaged && process.send) process.on('message', (msg) => msg === 'formax:quit' && app.quit())

// No embedded web views, ever: nothing in the app uses <webview> (ADR 0042).
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
