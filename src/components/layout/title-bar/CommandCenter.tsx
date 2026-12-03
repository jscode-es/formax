'use client'

import { Redo2, Search, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Kbd } from '@kivora/nextjs'
import { IconButton } from '@/components/ui/IconButton'
import { executeCommand } from '@/lib/commands/app-commands'
import { selectCanRedo, selectCanUndo, selectDirty, useDocumentStore } from '@/stores/document-store'

export function CommandCenter() {
  const { t } = useTranslation()
  const name = useDocumentStore((s) => s.history.present.name)
  const dirty = useDocumentStore(selectDirty)
  const canUndo = useDocumentStore(selectCanUndo)
  const canRedo = useDocumentStore(selectCanRedo)
  const title = `${name || t('project.untitled')}${dirty ? ' •' : ''}`

  return (
    <div className="command-center">
      <IconButton icon={Undo2} label={t('menu.undo')} shortcut="Ctrl+Z" disabled={!canUndo} onClick={() => executeCommand('edit.undo')} />
      <IconButton icon={Redo2} label={t('menu.redo')} shortcut="Ctrl+Y" disabled={!canRedo} onClick={() => executeCommand('edit.redo')} />
      <Button
        variant="outline"
        size="sm"
        className="command-search"
        aria-label={t('menu.commandPalette')}
        onClick={() => executeCommand('view.commandPalette')}
      >
        <Icon icon={Search} size={13} />
        <span className="command-search-title">{title}</span>
        <Kbd size="sm" variant="outline" className="command-kbd">Ctrl+Shift+P</Kbd>
      </Button>
    </div>
  )
}
