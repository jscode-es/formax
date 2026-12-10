'use client'

import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input } from '@kivora/nextjs'
import { useDialogStore } from '@/stores/dialog-store'
import { CommandPalette } from './CommandPalette'
import { UnsavedChangesDialog } from './UnsavedChangesDialog'
import { ModelsDialog } from './ModelsDialog'
import { CompareSettingsDialog } from './CompareSettingsDialog'
import { SettingsDialog } from './SettingsDialog'
import { VersionsDialog } from './VersionsDialog'
import { AboutDialog } from './AboutDialog'
import { LegalDialog } from './LegalDialog'
import { FeedbackDialog } from './FeedbackDialog'
import { OnboardingDialog } from './OnboardingDialog'
import { DocsDialog } from './DocsDialog'
import { ShortcutsDialog } from './ShortcutsDialog'
import { LogsDialog } from './LogsDialog'
import { UpdatesDialog } from './UpdatesDialog'

function ConfirmDialog() {
  const { t } = useTranslation()
  const req = useDialogStore((s) => s.confirm)
  const answer = useDialogStore((s) => s.answerConfirm)
  return (
    <Dialog open={!!req} onOpenChange={(open) => !open && answer(false)}>
      <DialogContent className="confirm-dialog">
        <DialogHeader>
          <DialogTitle>{req?.title}</DialogTitle>
          {req?.description && <DialogDescription className="pre-line">{req.description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => answer(false)}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant={req?.danger ? 'destructive' : 'default'} autoFocus onClick={() => answer(true)}>
            {req?.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PromptDialog() {
  const { t } = useTranslation()
  const req = useDialogStore((s) => s.prompt)
  const answer = useDialogStore((s) => s.answerPrompt)
  return (
    <Dialog open={!!req} onOpenChange={(open) => !open && answer(null)}>
      <DialogContent className="collection-dialog">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const value = String(new FormData(e.currentTarget).get('value') ?? '').trim()
            if (value) answer(value)
          }}
        >
          <DialogHeader>
            <DialogTitle>{req?.title}</DialogTitle>
          </DialogHeader>
          <Input
            key={req?.initialValue}
            name="value"
            defaultValue={req?.initialValue}
            placeholder={req?.placeholder}
            aria-label={req?.title}
            autoFocus
            maxLength={req?.maxLength ?? 120}
            className="collection-dialog-input"
          />
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => answer(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm">
              {req?.confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** All app-level modal dialogs, driven by useDialogStore. */
export function AppDialogs() {
  return (
    <>
      <UnsavedChangesDialog />
      <ConfirmDialog />
      <PromptDialog />
      <VersionsDialog />
      <ModelsDialog />
      <CompareSettingsDialog />
      <SettingsDialog />
      <DocsDialog />
      <ShortcutsDialog />
      <LogsDialog />
      <AboutDialog />
      <LegalDialog />
      <FeedbackDialog />
      <OnboardingDialog />
      <UpdatesDialog />
      <CommandPalette />
    </>
  )
}
