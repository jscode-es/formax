/**
 * Development only (Windows): puts the ForMax icon inside node_modules/electron/dist/electron.exe.
 *
 * In development the app runs as electron.exe, whose embedded icon is the Electron logo, and
 * Windows falls back to that icon for the taskbar whenever its icon cache forgets ours, even
 * though the window declares the cube (ADR 0026). With the icon inside the executable that fallback
 * shows the cube too. It uses resedit (pure JS, the library electron-builder uses for the same
 * job), runs before `electron .` in `npm run dev:electron`, and is idempotent: a marker file next
 * to the executable records which icon it holds. Reinstalling Electron restores the original, and
 * the next `npm run dev` patches it again. Never fails the dev start: on any error it only warns.
 *
 * Usage: node scripts/dev-electron-icon.mjs [path/to/electron.exe]
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

function main() {
  const exePath = process.argv[2] ?? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  const icoPath = path.join(root, 'resources', 'icons', 'icon.ico')
  if (!process.argv[2] && process.platform !== 'win32') return
  if (!existsSync(exePath) || !existsSync(icoPath)) return

  const ico = readFileSync(icoPath)
  const markerPath = `${exePath}.formax-icon`
  const exe = readFileSync(exePath)
  // Marker = hash of our icon + size of the executable: a new icon or a reinstalled Electron re-patches.
  const marker = `${createHash('sha256').update(ico).digest('hex')}:${exe.length}`
  if (existsSync(markerPath) && readFileSync(markerPath, 'utf8') === marker) return

  const ResEdit = require('resedit')
  const nt = ResEdit.NtExecutable.from(exe, { ignoreCert: true })
  const res = ResEdit.NtExecutableResource.from(nt)
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)
  if (!groups.length) throw new Error('electron.exe has no icon group')
  const icons = ResEdit.Data.IconFile.from(ico).icons.map((i) => i.data)
  // Replace every icon group (the main one is what the taskbar and Explorer show).
  for (const g of groups) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons)
  res.outputResource(nt)
  const out = Buffer.from(nt.generate())
  writeFileSync(exePath, out)
  writeFileSync(markerPath, `${createHash('sha256').update(ico).digest('hex')}:${out.length}`)
  console.log(`[dev-icon] ForMax icon written into ${path.relative(root, exePath)}`)
}

try {
  main()
} catch (err) {
  // EBUSY/EPERM: Electron is still running; the next start patches it.
  console.warn(`[dev-icon] could not set the icon of electron.exe: ${err instanceof Error ? err.message : String(err)}`)
}
