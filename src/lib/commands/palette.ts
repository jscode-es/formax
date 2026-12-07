/**
 * Entries of the command palette (Ctrl+Shift+P), built from what already describes
 * the app: menus, workspaces, each workspace's sidebar tools/actions and the
 * option-panel buttons. Only commands with a handler are listed, so the palette
 * never offers something that does nothing.
 */
import i18n from '@/i18n'
import { MENUS } from '@/components/layout/title-bar/menu-definition'
import { KEYMAP, shortcutFor } from '@/lib/keymap/keymap'
import { useToolStore } from '@/stores/tool-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { OPTIONS } from '@/workspaces/options'
import { WORKSPACE_IDS, type WorkspaceId } from '@/workspaces/registry'
import { SIDEBARS } from '@/workspaces/sidebars'
import { canExecute, executeCommand } from './app-commands'
import { AI_PRESET_IDS, applyAiPreset } from '@/lib/ai/presets'
import { toast } from '@/lib/notify/toast'

export interface PaletteEntry {
  /** Stable id (used for "recently used"). */
  id: string
  label: string
  /** Where it comes from: menu or workspace name. */
  group: string
  shortcut?: string
  /** Extra searchable text (not shown). */
  keywords?: string
  run: () => void
}

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)

function inWorkspace(ws: WorkspaceId, fn: () => void): () => void {
  return () => {
    const store = useWorkspaceStore.getState()
    if (store.active !== ws) store.setActive(ws)
    fn()
  }
}

type PaletteSource = () => PaletteEntry[]
const sources: PaletteSource[] = []

/** Extra entries computed when the palette opens (plugin commands, B17.1). */
export function registerPaletteSource(source: PaletteSource): void {
  sources.push(source)
}

/** `all`: also commands without a handler right now (names for the shortcuts table). */
export function buildPaletteEntries(all = false): PaletteEntry[] {
  const available = (command: string) => all || canExecute(command)
  const out: PaletteEntry[] = []
  const seen = new Set<string>()
  const add = (e: PaletteEntry) => {
    if (seen.has(e.id)) return
    seen.add(e.id)
    out.push(e)
  }

  for (const menu of MENUS) {
    const group = t(menu.labelKey)
    for (const entry of menu.entries) {
      if (entry.type !== 'item' || entry.command === 'view.commandPalette' || !available(entry.command)) continue
      add({
        id: `cmd:${entry.command}`,
        label: t(entry.labelKey),
        group,
        shortcut: shortcutFor(entry.command, undefined, entry.shortcut),
        keywords: entry.command,
        run: () => executeCommand(entry.command),
      })
    }
  }

  const goGroup = t('palette.workspaces')
  for (const ws of WORKSPACE_IDS) {
    add({
      id: `ws:${ws}`,
      label: t('palette.goTo', { name: t(`workspaces.${ws}`) }),
      group: goGroup,
      keywords: ws,
      run: () => executeCommand(`workspace:${ws}`),
    })
  }

  for (const ws of WORKSPACE_IDS) {
    const group = t(`workspaces.${ws}`)
    for (const section of SIDEBARS[ws].sections) {
      for (const item of section.items) {
        const command = item.kind === 'tool' ? `${ws}.tool.${item.id}` : `${ws}.${item.id}`
        // Selecting a tool always works (the tool store); an action needs its handler.
        if (item.kind === 'action' && !available(command)) continue
        add({
          id: `side:${command}`,
          label: t(`tools.${item.id}`),
          group,
          shortcut: shortcutFor(command, ws),
          keywords: `${t(`sidebar.${section.id}`)} ${command}`,
          run: inWorkspace(ws, () => {
            if (item.kind === 'tool') useToolStore.getState().setTool(ws, item.id)
            executeCommand(command)
          }),
        })
      }
    }
    for (const section of OPTIONS[ws].sections) {
      for (const field of section.fields) {
        if (field.type !== 'button' || !available(field.command)) continue
        add({
          id: `opt:${field.command}`,
          label: t(`options.fields.${field.id}`),
          group,
          shortcut: shortcutFor(field.command, ws),
          keywords: `${t(`options.sections.${section.id}`)} ${field.command}`,
          run: inWorkspace(ws, () => executeCommand(field.command)),
        })
      }
    }
  }
  // AI › Presets (AI › Presets in the sidebar opens the palette filtered to these).
  const aiGroup = t('workspaces.ai')
  for (const id of AI_PRESET_IDS) {
    const name = t(`aiPresets.${id}`)
    add({
      id: `ai.preset:${id}`,
      label: t('aiPresets.entry', { name }),
      group: aiGroup,
      keywords: `${t('aiPresets.keywords')} ${id}`,
      run: inWorkspace('ai', () => {
        applyAiPreset(id)
        toast.success(t('aiPresets.applied', { name }))
      }),
    })
  }
  for (const source of sources) for (const e of source()) add(e)
  return out
}

/** Readable name of each command the palette knows (for the shortcuts table). */
export function commandLabels(): Map<string, string> {
  const labels = new Map<string, string>()
  for (const e of buildPaletteEntries(true)) {
    const command = e.id.slice(e.id.indexOf(':') + 1)
    if (e.id.startsWith('ws:') || labels.has(command)) continue
    labels.set(command, e.group && !e.id.startsWith('cmd:') ? `${e.label} · ${e.group}` : e.label)
  }
  // Shortcuts with no menu, tool or button of their own (brush undo, extra views…).
  for (const b of KEYMAP) {
    const key = `shortcutNames.${b.command.replaceAll('.', '_')}`
    if (!labels.has(b.command) && i18n.exists(key)) labels.set(b.command, t(key))
  }
  return labels
}

// ── Recently used (kept per user in this browser profile; best effort) ──────
const RECENT_KEY = 'formax.palette.recent'
const MAX_RECENT = 8

export function recentPaletteIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}

export function rememberPaletteEntry(id: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentPaletteIds().filter((x) => x !== id)].slice(0, MAX_RECENT)))
  } catch {
    // Storage unavailable: the palette still works without history.
  }
}
