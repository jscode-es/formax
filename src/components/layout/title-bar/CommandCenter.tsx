'use client'

import { Redo2, Search, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Kbd } from '@kivora/nextjs'
import { IconButton } from '@/components/ui/IconButton'
import { executeCommand } from '@/lib/commands/app-commands'
import { shortcutFor } from '@/lib/keymap/keymap'
import { useSettingsStore } from '@/stores/settings-store'
import { selectCanRedo, selectCanUndo, selectDirty, useDocumentStore } from '@/stores/document-store'

export function CommandCenter() {
  const { t } = useTranslation()
  const name = useDocumentStore((s) => s.history.present.name)
  const dirty = useDocumentStore(selectDirty)
  const canUndo = useDocumentStore(selectCanUndo)
  const canRedo = useDocumentStore(selectCanRedo)
  const title = `${name || t('project.untitled')}${dirty ? ' •' : ''}`
  useSettingsStore((s) => s.values.keyOverrides) // re-render when shortcuts change
  const palette = shortcutFor('view.commandPalette')

  return (
    <div className="command-center">
      <IconButton icon={Undo2} label={t('menu.undo')} shortcut={shortcutFor('edit.undo')} disabled={!canUndo} onClick={() => executeCommand('edit.undo')} />
      <IconButton icon={Redo2} label={t('menu.redo')} shortcut={shortcutFor('edit.redo')} disabled={!canRedo} onClick={() => executeCommand('edit.redo')} />
      <Button
        variant="outline"
        size="sm"
        className="command-search"
        aria-label={t('menu.commandPalette')}
        onClick={() => executeCommand('view.commandPalette')}
      >
        <Icon icon={Search} size={13} />
        <span className="command-search-title">{title}</span>
        {palette && (
          <Kbd size="sm" variant="outline" className="command-kbd">
            {palette}
          </Kbd>
        )}
      </Button>
    </div>
  )
}
