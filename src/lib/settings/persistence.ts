/**
 * Loads settings at boot, applies them and saves every change (debounced) to
 * userData/settings.json through the file bridge (no new IPC surface).
 */
import i18n from '@/i18n'
import { languageDir } from '@shared/i18n/languages'
import { setKeyOverrides } from '@/lib/keymap/keymap'
import { applyTheme, THEME_EVENT } from './theme'
import { useSettingsStore } from '@/stores/settings-store'
import { useViewportStore } from '@/stores/viewport-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { ACCENTS, DEFAULT_SETTINGS, parseSettings, type Settings } from './schema'

const FILE = 'settings.json'
let saveTimer: ReturnType<typeof setTimeout> | undefined

async function filePath(): Promise<string | null> {
  const api = window.formax
  if (!api) return null
  const { userData } = await api.app.getPaths()
  return `${userData.replace(/[\\/]+$/, '')}/${FILE}`
}

/** Side effects of the settings that act on the whole UI (live). */
function applyLive(s: Settings, prev?: Settings): void {
  if (!prev || s.language !== prev.language) void i18n.changeLanguage(s.language)
  const root = document.documentElement
  if (!prev || s.uiScale !== prev.uiScale) window.formax?.window.setZoom(Number(s.uiScale) / 100)
  if (!prev || s.accent !== prev.accent) root.style.setProperty('--accent', ACCENTS[s.accent])
  if (!prev || s.theme !== prev.theme) applyTheme(s.theme)
  // Canvases read the accent too: let them repaint.
  else if (s.accent !== prev.accent) window.dispatchEvent(new CustomEvent(THEME_EVENT))
  if (!prev || s.reduceMotion !== prev.reduceMotion) root.classList.toggle('reduce-motion', s.reduceMotion)
  if (!prev || s.language !== prev.language) {
    root.lang = s.language
    root.dir = languageDir(s.language)
  }
  if (!prev || s.keyOverrides !== prev.keyOverrides) setKeyOverrides(s.keyOverrides)
}

/** Settings that only decide how a session starts. */
function applyStartup(s: Settings): void {
  if (s.startWorkspace !== 'last') useWorkspaceStore.getState().setActive(s.startWorkspace)
  const vs = useViewportStore.getState()
  vs.setShading(s.viewportShading)
  if (vs.grid !== s.viewportGrid) vs.toggleGrid()
  vs.setOrthographic(s.viewportOrthographic)
}

export async function loadSettings(): Promise<void> {
  let values = DEFAULT_SETTINGS
  try {
    const path = await filePath()
    const bytes = path ? await window.formax!.fs.readFileIfExists(path) : null
    // First run (no file yet): defaults.
    if (bytes) values = parseSettings(JSON.parse(new TextDecoder().decode(bytes)))
  } catch (err) {
    console.warn('[settings] unreadable settings.json, using defaults', err)
  }
  useSettingsStore.getState().replace(values)
  applyLive(values)
  applyStartup(values)
  useSettingsStore.subscribe((s, prev) => {
    if (s.values === prev.values) return
    applyLive(s.values, prev.values)
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void save(s.values), 400)
  })
}

async function save(values: Settings): Promise<void> {
  try {
    const path = await filePath()
    if (path) await window.formax!.fs.writeFile(path, new TextEncoder().encode(JSON.stringify(values, null, 2)))
  } catch (err) {
    console.error('[settings] save failed', err)
  }
}

export function resetSettings(): void {
  useSettingsStore.getState().replace(DEFAULT_SETTINGS)
}
