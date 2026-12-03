'use client'

import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input } from '@kivora/nextjs'

interface CollectionDialogProps {
  open: boolean
  mode: 'create' | 'rename'
  initialName?: string
  onOpenChange: (open: boolean) => void
  onSubmit: (name: string) => void
}

/** Name prompt for creating or renaming a collection. */
export function CollectionDialog({ open, mode, initialName = '', onOpenChange, onSubmit }: CollectionDialogProps) {
  const { t } = useTranslation()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="collection-dialog">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const name = String(new FormData(e.currentTarget).get('name') ?? '').trim()
            if (name) {
              onSubmit(name)
              onOpenChange(false)
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t(mode === 'create' ? 'library.collections.new' : 'library.collections.rename')}</DialogTitle>
          </DialogHeader>
          <Input
            key={`${open}-${initialName}`}
            name="name"
            defaultValue={initialName}
            placeholder={t('library.collections.namePlaceholder')}
            aria-label={t('library.collections.namePlaceholder')}
            autoFocus
            maxLength={60}
            className="collection-dialog-input"
          />
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm">
              {t(mode === 'create' ? 'common.create' : 'common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
