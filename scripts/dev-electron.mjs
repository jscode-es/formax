/**
 * Development only: runs Electron and restarts it when the main process changes.
 *
 * `npm run dev` used to start `electron .` once, so a change in electron/ or shared/ needed the
 * whole command restarted by hand. This script compiles the main process (tsconfig.electron.json),
 * starts Electron and watches electron/ and shared/. On a change it waits for things to settle,
 * compiles again and, if the build is clean, asks the app to quit (over the IPC channel, so its
 * engines and servers stop as on any quit) and starts it again. A failed build keeps the running
 * app and prints the errors. If the app does not close (it asks about unsaved changes), nothing is
 * forced: the restart happens once it closes.
 *
 * Closing the app window yourself ends this script too, so `concurrently -k` stops Next as before.
 *
 * Usage: node scripts/dev-electron.mjs
 */
import { spawn } from 'node:child_process'
import { watch } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const electronBin = require('electron') // path of the Electron executable
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc')
const WATCHED = ['electron', 'shared']
const SETTLE_MS = 800

const log = (msg) => console.log(`[dev-electron] ${msg}`)

let child = null
/** True while this script itself closes Electron (to restart it), so its exit does not end the script. */
let restarting = false

function build() {
  return new Promise((resolve) => {
    const tsc = spawn(process.execPath, [tscBin, '-p', 'tsconfig.electron.json'], { cwd: root, stdio: 'inherit' })
    tsc.on('exit', (code) => resolve(code === 0))
  })
}

function start() {
  child = spawn(electronBin, ['.'], { cwd: root, stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, NODE_ENV: 'development' } })
  child.on('exit', (code) => {
    child = null
    if (restarting) return
    log('Electron closed')
    process.exit(code ?? 0)
  })
}

function stop() {
  return new Promise((resolve) => {
    if (!child) return resolve()
    restarting = true
    const slow = setTimeout(() => log('waiting for the app to close (unsaved changes?)'), 10_000)
    child.once('exit', () => {
      clearTimeout(slow)
      restarting = false
      resolve()
    })
    child.send('formax:quit')
  })
}

let timer = null
let busy = false
let again = false

async function restart(reason) {
  if (busy) {
    again = true
    return
  }
  busy = true
  log(`${reason}: compiling the main process`)
  if (await build()) {
    log('restarting Electron')
    await stop()
    start()
  } else {
    log('build failed: the running app is kept')
  }
  busy = false
  if (again) {
    again = false
    void restart('more changes')
  }
}

function onChange(dir, file) {
  if (!file || !/\.(ts|tsx|json)$/.test(file)) return
  clearTimeout(timer)
  timer = setTimeout(() => void restart(`changed ${path.join(dir, file)}`), SETTLE_MS)
}

for (const dir of WATCHED) {
  try {
    watch(path.join(root, dir), { recursive: true }, (_event, file) => onChange(dir, file))
  } catch (err) {
    log(`cannot watch ${dir}: ${err instanceof Error ? err.message : err}`)
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    restarting = true
    child?.kill()
    process.exit(0)
  })
}

start()
log(`watching ${WATCHED.join(', ')}`)
