'use client'

import { Bug, ExternalLink, Lightbulb } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Input,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from '@kivora/nextjs'
import { systemReport } from './AboutDialog'
import { type FeedbackDraft, type FeedbackKind, MAX_TITLE_LENGTH, isDraftValid, sendFeedback } from '@/lib/feedback/issue'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import type { AppInfo } from '@shared/types/formax-api'
import type { HardwareProfile } from '@shared/types/system'

/** Help › Report a bug / suggest a feature (ADR 0028). */
export function FeedbackDialog() {
  const open = useDialogStore((s) => s.help === 'feedback')
  const openHelp = useDialogStore((s) => s.openHelp)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && openHelp(null)}>
      <DialogContent className="help-dialog feedback-dialog">
        {/* Mounted on each opening, so the form starts empty. */}
        <FeedbackForm />
      </DialogContent>
    </Dialog>
  )
}

function FeedbackForm() {
  const { t } = useTranslation()
  const openHelp = useDialogStore((s) => s.openHelp)
  const initialKind = useDialogStore((s) => (s.helpTopic === 'feature' ? 'feature' : 'bug'))
  const [kind, setKind] = useState<FeedbackKind>(initialKind)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [details, setDetails] = useState('')
  const [includeSystem, setIncludeSystem] = useState(true)
  const [system, setSystem] = useState('')

  useEffect(() => {
    const api = window.formax?.app
    if (!api) return
    let info: AppInfo | null = null
    let hw: HardwareProfile | null = null
    const update = () => setSystem(systemReport(info, hw))
    void api.getInfo().then((i) => { info = i; update() }).catch(() => undefined)
    void api.getHardware().then((h) => { hw = h; update() }).catch(() => undefined)
  }, [])

  const draft: FeedbackDraft = { kind, title, description, details, system: includeSystem ? system : undefined }
  const valid = isDraftValid(draft)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!valid) return
    try {
      sendFeedback(draft)
      toast.success(t('feedback.opened'))
      openHelp(null)
    } catch {
      toast.error(t('feedback.failed'))
    }
  }

  return (
    <form className="feedback-form" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle className="help-title">{t('feedback.title')}</DialogTitle>
        <DialogDescription>{t('feedback.description')}</DialogDescription>
      </DialogHeader>

      <ToggleGroup type="single" value={kind} onValueChange={(v) => v && setKind(v as FeedbackKind)} className="feedback-kind">
        <ToggleGroupItem value="bug" size="sm">
          <Icon icon={Bug} size={14} />
          {t('feedback.kinds.bug')}
        </ToggleGroupItem>
        <ToggleGroupItem value="feature" size="sm">
          <Icon icon={Lightbulb} size={14} />
          {t('feedback.kinds.feature')}
        </ToggleGroupItem>
      </ToggleGroup>

      <label className="feedback-field">
        <span>{t('feedback.fields.title')}</span>
        <Input
          autoFocus
          value={title}
          maxLength={MAX_TITLE_LENGTH}
          placeholder={t(`feedback.placeholders.${kind}.title`)}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="feedback-field">
        <span>{t(`feedback.fields.${kind}.description`)}</span>
        <Textarea rows={4} value={description} placeholder={t(`feedback.placeholders.${kind}.description`)} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="feedback-field">
        <span>{t(`feedback.fields.${kind}.details`)}</span>
        <Textarea rows={3} value={details} placeholder={t(`feedback.placeholders.${kind}.details`)} onChange={(e) => setDetails(e.target.value)} />
      </label>

      <label className="feedback-check">
        <Checkbox checked={includeSystem} onCheckedChange={(v) => setIncludeSystem(v === true)} />
        <span>{t('feedback.includeSystem')}</span>
      </label>
      {includeSystem && system && <pre className="feedback-system mono">{system}</pre>}

      <p className="feedback-note">{t('feedback.note')}</p>

      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" onClick={() => openHelp(null)}>
          {t('feedback.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!valid}>
          <Icon icon={ExternalLink} size={14} />
          {t('feedback.submit')}
        </Button>
      </DialogFooter>
    </form>
  )
}
