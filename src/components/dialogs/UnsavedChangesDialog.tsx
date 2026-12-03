'use client'

import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@kivora/nextjs'
import { useDialogStore } from '@/stores/dialog-store'

/** "Save changes to X?" — Save / Don't save / Cancel. */
export function UnsavedChangesDialog() {
  const { t } = useTranslation()
  const unsaved = useDialogStore((s) => s.unsaved)
  const answer = useDialogStore((s) => s.answerUnsaved)

  return (
    <Dialog open={!!unsaved} onOpenChange={(open) => !open && answer('cancel')}>
      <DialogContent className="confirm-dialog">
        <DialogHeader>
          <DialogTitle>{t('project.unsavedTitle', { name: unsaved?.projectName ?? '' })}</DialogTitle>
          <DialogDescription>{t('project.unsavedDescription')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => answer('cancel')}>
            {t('common.cancel')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => answer('discard')}>
            {t('project.dontSave')}
          </Button>
          <Button size="sm" autoFocus onClick={() => answer('save')}>
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
