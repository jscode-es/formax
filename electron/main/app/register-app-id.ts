import { app } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { APP_USER_MODEL_ID } from './app-id'
import { appIconPngPath } from './icon'

/**
 * Windows, development only: registers our AppUserModelId under HKCU with its name and icon.
 *
 * In development the process is electron.exe, whose embedded icon is the Electron logo, and there
 * is no Start menu shortcut for our id. Windows then picks the taskbar (and notification) icon of
 * the id from its own icon cache, which it rebuilds from time to time, and it ended up showing the
 * Electron logo again even though the window declares ours (`setAppDetails`). The registry entry
 * (`HKCU\Software\Classes\AppUserModelId\<id>`: DisplayName, IconUri) is the association Windows
 * documents for unpackaged apps, so the cube no longer depends on that cache. It is rewritten on
 * every start (it is cheap) so it follows the project if the folder moves.
 *
 * The installed app does not need it: the installer's Start menu shortcut carries the id and the
 * executable has the icon embedded. Never throws: a failure only leaves Windows' own choice.
 */
export function registerDevAppUserModelId(): Promise<void> {
  if (process.platform !== 'win32' || app.isPackaged) return Promise.resolve()
  const icon = appIconPngPath()
  if (!existsSync(icon)) {
    console.warn('[app-id] icon not found, the taskbar may show the Electron logo:', icon)
    return Promise.resolve()
  }
  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_USER_MODEL_ID}`
  const add = (name: string, value: string) =>
    new Promise<void>((resolve) => {
      // reg.exe with an argument list (no shell): the path cannot inject anything.
      execFile('reg', ['add', key, '/v', name, '/t', 'REG_EXPAND_SZ', '/d', value, '/f'], { windowsHide: true, timeout: 5000 }, (err) => {
        if (err) console.warn(`[app-id] could not register ${name}:`, err.message)
        resolve()
      })
    })
  return Promise.all([add('DisplayName', 'ForMax (dev)'), add('IconUri', icon)]).then(() => undefined)
}
