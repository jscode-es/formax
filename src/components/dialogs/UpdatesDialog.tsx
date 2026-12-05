'use client'

import { CircleAlert, CircleCheck, Download, RefreshCw, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, ScrollArea, Spinner, Switch } from '@kivora/nextjs'
import { Markdown } from '@/components/ui/Markdown'
import { fetchUpdateInfo } from '@/lib/app/updates'
import { useDialogStore } from '@/stores/dialog-store'
import { useSettingsStore } from '@/stores/settings-store'
import type { UpdateInfo } from '@shared/update/version'

type State = { kind: 'checking' } | { kind: 'desktopOnly' } | { kind: 'done'; info: UpdateInfo }

/** Help › Check for updates: asks GitHub once per opening and shows the result. Downloads nothing. */
export function UpdatesDialog() {
  const open = useDialogStore((s) => s.help === 'updates')
  const openHelp = useDialogStore((s) => s.openHelp)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && openHelp(null)}>
      <DialogContent className="help-dialog updates-dialog">
        {/* Mounted on each opening, which runs one check. */}
        <UpdatesContent />
      </DialogContent>
    </Dialog>
  )
}

function UpdatesContent() {
  const { t, i18n } = useTranslation()
  const openHelp = useDialogStore((s) => s.openHelp)
  const onStart = useSettingsStore((s) => s.values.checkUpdatesOnStart)
  const [state, setState] = useState<State>({ kind: 'checking' })
  const run = useRef(0)

  /** Asks GitHub; only the latest request may write the result (and none after closing). */
  const ask = useCallback(() => {
    const my = ++run.current
    fetchUpdateInfo()
      .then((info) => {
        if (my === run.current) setState(info ? { kind: 'done', info } : { kind: 'desktopOnly' })
      })
      .catch((err: unknown) => {
        if (my === run.current) setState({ kind: 'done', info: { current: '', latest: null, available: false, url: '', error: err instanceof Error ? err.message : String(err) } })
      })
  }, [])

  useEffect(() => {
    const requests = run
    ask()
    // Closing invalidates the request in flight.
    return () => {
      requests.current++
    }
  }, [ask])

  const checkAgain = () => {
    setState({ kind: 'checking' })
    ask()
  }

  const info = state.kind === 'done' ? state.info : null
  const date = info?.publishedAt ? new Date(info.publishedAt).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) : null

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('updates.title')}</DialogTitle>
        <DialogDescription>{t('updates.description')}</DialogDescription>
      </DialogHeader>

      <div className="updates-status" role="status" aria-live="polite">
        {state.kind === 'checking' && (
          <>
            <Spinner size="sm" />
            <span>{t('updates.checking')}</span>
          </>
        )}
        {state.kind === 'desktopOnly' && (
          <>
            <Icon icon={CircleAlert} size={18} className="updates-icon warn" />
            <span>{t('updates.desktopOnly')}</span>
          </>
        )}
        {info?.error && (
          <>
            <Icon icon={CircleAlert} size={18} className="updates-icon danger" />
            <div className="updates-text">
              <strong>{t('updates.failed')}</strong>
              <span className="updates-detail">{t('updates.failedHint', { error: info.error })}</span>
            </div>
          </>
        )}
        {info && !info.error && !info.available && (
          <>
            <Icon icon={CircleCheck} size={18} className="updates-icon ok" />
            <div className="updates-text">
              <strong>{t('updates.upToDate', { version: info.current })}</strong>
              {!info.latest && <span className="updates-detail">{t('updates.noReleases')}</span>}
            </div>
          </>
        )}
        {info?.available && info.latest && (
          <>
            <Icon icon={Sparkles} size={18} className="updates-icon accent" />
            <div className="updates-text">
              <strong>{t('updates.newVersion', { version: info.latest })}</strong>
              <span className="updates-detail">
                {t('updates.youHave', { version: info.current })}
                {date ? ` · ${t('updates.publishedOn', { date })}` : ''}
              </span>
            </div>
          </>
        )}
      </div>

      {info?.available && (
        <section className="updates-notes">
          <h4>{t('updates.notes')}</h4>
          <ScrollArea className="updates-notes-scroll">
            {info.notes ? <Markdown text={info.notes} /> : <p className="updates-detail">{t('updates.noNotes')}</p>}
          </ScrollArea>
          <p className="updates-detail">{t('updates.manualInstall')}</p>
        </section>
      )}

      <label className="updates-auto">
        <Switch checked={onStart} onCheckedChange={(v: boolean) => useSettingsStore.getState().set('checkUpdatesOnStart', v)} />
        <span>{t('settings.rows.checkUpdatesOnStart')}</span>
      </label>

      <DialogFooter>
        {state.kind !== 'checking' && state.kind !== 'desktopOnly' && (
          <Button variant="ghost" size="sm" onClick={checkAgain}>
            <Icon icon={RefreshCw} size={14} />
            {t('updates.checkAgain')}
          </Button>
        )}
        {info?.available ? (
          <Button size="sm" autoFocus onClick={() => void window.open(info.url, '_blank')}>
            <Icon icon={Download} size={14} />
            {t('updates.download')}
          </Button>
        ) : (
          <Button size="sm" autoFocus onClick={() => openHelp(null)}>
            {t('common.close')}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
