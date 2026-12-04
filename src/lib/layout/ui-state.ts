/**
 * Remembers the interface between sessions (B16.4): panels, side-bar view and last
 * workspace, saved debounced to userData/ui-state.json through the file bridge.
 * "Reset layout" restores the defaults and forgets the saved panel sizes.
 */
import { useLayoutStore } from '@/stores/layout-store'
import { useSettingsStore } from '@/stores/settings-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { parseUiState, UI_STATE_VERSION, type UiState } from './ui-state-schema'

const FILE = 'ui-state.json'
/** Prefix of the keys the resizable panel groups use for their sizes. */
const SIZE_KEY = 'react-resizable-panels:formax:layout'
let saveTimer: ReturnType<typeof setTimeout> | undefined

async function filePath(): Promise<string | null> {
  const api = window.formax
  if (!api) return null
  const { userData } = await api.app.getPaths()
  return `${userData.replace(/[\\/]+$/, '')}/${FILE}`
}

function snapshot(): UiState {
  const { panels, sidebarView } = useLayoutStore.getState()
  return { version: UI_STATE_VERSION, panels, sidebarView, workspace: useWorkspaceStore.getState().active }
}

async function save(): Promise<void> {
  try {
    const path = await filePath()
    if (path) await window.formax!.fs.writeFile(path, new TextEncoder().encode(JSON.stringify(snapshot())))
  } catch (err) {
    console.error('[ui-state] save failed', err)
  }
}

function scheduleSave(): void {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = undefined
    void save()
  }, 400)
}

/** Boot step, after the settings: they decide whether the last workspace is reopened. */
export async function loadUiState(): Promise<void> {
  try {
    const path = await filePath()
    const bytes = path ? await window.formax!.fs.readFileIfExists(path) : null
    const saved = bytes ? parseUiState(JSON.parse(new TextDecoder().decode(bytes))) : null
    if (saved) {
      useLayoutStore.getState().restore(saved)
      if (useSettingsStore.getState().values.startWorkspace === 'last') useWorkspaceStore.getState().setActive(saved.workspace)
    }
  } catch (err) {
    console.warn('[ui-state] unreadable ui-state.json, using the default layout', err)
  }
  useLayoutStore.subscribe((s, prev) => {
    if (s.panels !== prev.panels || s.sidebarView !== prev.sidebarView) scheduleSave()
  })
  useWorkspaceStore.subscribe((s, prev) => {
    if (s.active !== prev.active) scheduleSave()
  })
  window.addEventListener('beforeunload', () => {
    if (saveTimer === undefined) return
    clearTimeout(saveTimer)
    void save()
  })
}

export function resetLayout(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(SIZE_KEY)) localStorage.removeItem(key)
  } catch {
    // Storage unavailable: sizes were not saved either.
  }
  useLayoutStore.getState().reset()
}
