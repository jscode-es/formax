'use client'

import { Keyboard, Search, Settings2 } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogTitle, Icon, Input, Kbd, ScrollArea } from '@kivora/nextjs'
import { commandLabels } from '@/lib/commands/palette'
import { effectiveKeymap, type EffectiveBinding } from '@/lib/keymap/keymap'
import { useDialogStore } from '@/stores/dialog-store'
import { useSettingsStore } from '@/stores/settings-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { WORKSPACE_IDS } from '@/workspaces/registry'

interface Entry {
  label: string
  /** One or more key combinations ("Ctrl+Y", "Ctrl+Shift+Z") or a mouse gesture. */
  keys: string[]
  /** Context shown under the label (e.g. "In sculpt mode"). */
  note?: string
}

interface Group {
  id: string
  title: string
  entries: Entry[]
}

/** Mouse gestures and modifiers per tool (not in the keymap: the viewport and each tool handle them). */
const MOUSE_GROUPS: { id: string; items: { id: string; keys: string[] }[] }[] = [
  {
    id: 'viewport',
    items: [
      { id: 'orbit', keys: ['mouse.left'] },
      { id: 'pan', keys: ['mouse.right'] },
      { id: 'zoom', keys: ['mouse.wheel', 'mouse.middle'] },
      { id: 'select', keys: ['mouse.click'] },
      { id: 'addSelect', keys: ['Shift+mouse.click'] },
      { id: 'boxSelect', keys: ['Ctrl+mouse.drag'] },
    ],
  },
  {
    id: 'tools',
    items: [
      { id: 'sculptSmooth', keys: ['Shift'] },
      { id: 'sculptInvert', keys: ['Ctrl'] },
      { id: 'paintErase', keys: ['Ctrl'] },
      { id: 'paintOrbit', keys: ['Alt+mouse.left'] },
      { id: 'weightPick', keys: ['Shift+mouse.click'] },
      { id: 'seamPath', keys: ['Shift+mouse.click'] },
      { id: 'seamClear', keys: ['Ctrl+mouse.click'] },
      { id: 'retopoTriangle', keys: ['Shift'] },
      { id: 'snapUv', keys: ['Ctrl'] },
    ],
  },
]

/** "Ctrl+Shift+P" → Ctrl, Shift, P (mouse parts translated). */
function Combo({ keys, mouse }: { keys: string; mouse: (k: string) => string }) {
  const parts = keys.split('+')
  return (
    <span className="shortcut-combo">
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="shortcut-plus">+</span>}
          <Kbd size="sm" variant="outline">
            {p.startsWith('mouse.') ? mouse(p) : p}
          </Kbd>
        </Fragment>
      ))}
    </span>
  )
}

/** Help › Keyboard shortcuts: the keys in use (with the user's changes), grouped and searchable. */
export function ShortcutsDialog() {
  const { t, i18n } = useTranslation()
  const open = useDialogStore((s) => s.help === 'shortcuts')
  const openHelp = useDialogStore((s) => s.openHelp)
  const overrides = useSettingsStore((s) => s.values.keyOverrides)
  const workspace = useWorkspaceStore((s) => s.active)
  const [query, setQuery] = useState('')

  const groups = useMemo<Group[]>(() => {
    if (!open) return []
    const labels = commandLabels()
    const label = (b: EffectiveBinding) =>
      labels.get(b.command) ?? (b.command.endsWith('.undo') ? t('menu.undo') : b.command.endsWith('.redo') ? t('menu.redo') : b.command)
    const merged = (list: EffectiveBinding[]): Entry[] => {
      const byCommand = new Map<string, Entry>()
      for (const b of list) {
        if (b.disabled) continue
        const key = `${b.command}|${b.when ?? ''}`
        const note = b.when ? t(`settings.shortcuts.${b.when}`) : undefined
        const e = byCommand.get(key)
        if (e) e.keys.push(b.keys)
        else byCommand.set(key, { label: label(b), keys: [b.keys], note })
      }
      return [...byCommand.values()]
    }
    const keymap = effectiveKeymap(overrides)
    const out: Group[] = [{ id: 'global', title: t('shortcutsHelp.global'), entries: merged(keymap.filter((b) => !b.workspace)) }]
    // The active workspace first, then the rest in the activity bar's order.
    const order = [workspace, ...WORKSPACE_IDS.filter((w) => w !== workspace)]
    for (const w of order) {
      const entries = merged(keymap.filter((b) => b.workspace === w))
      if (entries.length) out.push({ id: w, title: t(`workspaces.${w}`), entries })
    }
    for (const g of MOUSE_GROUPS) {
      out.push({ id: `mouse-${g.id}`, title: t(`shortcutsHelp.mouse.${g.id}`), entries: g.items.map((m) => ({ label: t(`shortcutsHelp.mouse.items.${m.id}`), keys: m.keys })) })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, overrides, workspace, i18n.language])

  const q = query.trim().toLowerCase()
  const mouse = (k: string) => t(`shortcutsHelp.mouse.keys.${k.slice(6)}`)
  const visible = q
    ? groups
        .map((g) => ({ ...g, entries: g.entries.filter((e) => `${e.label} ${e.keys.join(' ')} ${e.note ?? ''} ${g.title}`.toLowerCase().includes(q)) }))
        .filter((g) => g.entries.length)
    : groups

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) openHelp(null)
        setQuery('')
      }}
    >
      <DialogContent className="settings-dialog shortcuts-help-dialog">
        <DialogTitle className="settings-title help-title">
          <Icon icon={Keyboard} size={16} />
          {t('menu.shortcuts')}
        </DialogTitle>
        <div className="shortcuts-help-toolbar">
          <div className="settings-search">
            <Icon icon={Search} size={14} />
            <Input value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder={t('shortcutsHelp.search')} aria-label={t('shortcutsHelp.search')} autoFocus />
          </div>
          <Button variant="outline" size="sm" onClick={() => {
            openHelp(null)
            useDialogStore.getState().setSettingsOpen(true, 'shortcuts')
          }}>
            <Icon icon={Settings2} size={14} />
            {t('shortcutsHelp.customize')}
          </Button>
        </div>
        <ScrollArea className="shortcuts-help-content">
          {visible.length === 0 && <p className="settings-empty">{t('settings.noResults', { query })}</p>}
          <div className="shortcuts-help-grid">
            {visible.map((g) => (
              <section key={g.id} className="shortcuts-help-group">
                <h3>{g.title}</h3>
                <ul>
                  {g.entries.map((e, i) => (
                    <li key={i}>
                      <span className="shortcuts-help-label">
                        {e.label}
                        {e.note && <span className="shortcuts-help-note">{e.note}</span>}
                      </span>
                      <span className="shortcuts-help-keys">
                        {e.keys.map((k, j) => (
                          <Fragment key={k}>
                            {j > 0 && <span className="shortcut-or">/</span>}
                            <Combo keys={k} mouse={mouse} />
                          </Fragment>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
