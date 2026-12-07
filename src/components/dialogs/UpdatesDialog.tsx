'use client'

import { CircleAlert, CircleCheck, Download, ExternalLink, FolderOpen, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, Progress, ScrollArea, Spinner, Switch } from '@kivora/nextjs'
import { Markdown } from '@/components/ui/Markdown'
import { cancelUpdateInstaller, downloadUpdateInstaller, fetchUpdateInfo, openUpdateInstaller } from '@/lib/app/updates'
import { useDialogStore } from '@/stores/dialog-store'
import { useSettingsStore } from '@/stores/settings-store'
import { useUpdateStore } from '@/stores/update-store'
import { formatBytes, formatDuration } from '@shared/cdn/transfer'
import type { UpdateInfo } from '@shared/update/version'

type State = { kind: 'checking' } | { kind: 'desktopOnly' } | { kind: 'done'; info: UpdateInfo }

/**
 * Help › Check for updates: reads the CDN once per opening and shows the result. The installer is
 * downloaded (and verified) only when the user asks. When the installed version is below the
 * minimum supported one the dialog opens on its own and cannot be closed.
 */
export function UpdatesDialog() {
  const mandatory = useUpdateStore((s) => !!s.mandatory)
  const open = useDialogStore((s) => s.help === 'updates') || mandatory
  const openHelp = useDialogStore((s) => s.openHelp)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !mandatory && openHelp(null)}>
      <DialogContent
        className={mandatory ? 'help-dialog updates-dialog updates-mandatory' : 'help-dialog updates-dialog'}
        onEscapeKeyDown={(e) => mandatory && e.preventDefault()}
        onInteractOutside={(e) => mandatory && e.preventDefault()}
      >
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
  const mandatory = useUpdateStore((s) => s.mandatory)
  const download = useUpdateStore((s) => s.download)
  const [state, setState] = useState<State>({ kind: 'checking' })
  const run = useRef(0)

  /** Asks the CDN; only the latest request may write the result (and none after closing). */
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

  // A mandatory update stays on screen even if this check fails (e.g. the connection dropped).
  const checked = state.kind === 'done' ? state.info : null
  const info = mandatory && (!checked || checked.error || !checked.available) ? mandatory : checked
  const progress = download.kind === 'downloading' ? download.progress : null
  const linux = window.formax?.platform === 'linux'
  const date = info?.publishedAt ? new Date(info.publishedAt).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) : null

  return (
    <>
      <DialogHeader>
        <DialogTitle>{mandatory ? t('updates.mandatoryTitle') : t('updates.title')}</DialogTitle>
        <DialogDescription>{mandatory && mandatory.latest ? t('updates.mandatory', { current: mandatory.current, version: mandatory.latest }) : t('updates.description')}</DialogDescription>
      </DialogHeader>

      <div className="updates-status" role="status" aria-live="polite">
        {state.kind === 'checking' && !mandatory && (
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
            <Icon icon={info.mandatory ? ShieldAlert : Sparkles} size={18} className={info.mandatory ? 'updates-icon warn' : 'updates-icon accent'} />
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
          {download.kind === 'idle' && <p className="updates-detail">{t('updates.manualInstall')}</p>}
        </section>
      )}

      {info?.available && download.kind !== 'idle' && (
        <div className="updates-download" role="status" aria-live="polite">
          {download.kind === 'downloading' && (
            <>
              <span>{t('updates.downloading')}</span>
              <Progress size="sm" value={progress && progress.total ? (progress.received / progress.total) * 100 : undefined} />
              {progress && progress.total > 0 && (
                <span className="updates-detail">
                  {t(progress.etaSeconds != null && progress.etaSeconds > 0 ? 'aiModels.downloadDetail' : 'aiModels.downloadDetailNoEta', {
                    received: formatBytes(progress.received),
                    total: formatBytes(progress.total),
                    speed: formatBytes(Math.round(progress.bytesPerSecond)),
                    eta: formatDuration(progress.etaSeconds ?? 0),
                  })}
                </span>
              )}
            </>
          )}
          {download.kind === 'ready' && <span>{t('updates.downloaded')}</span>}
          {download.kind === 'failed' && <span className="updates-failed">{t('updates.downloadFailed')}</span>}
        </div>
      )}

      {!mandatory && (
        <label className="updates-auto">
          <Switch checked={onStart} onCheckedChange={(v: boolean) => useSettingsStore.getState().set('checkUpdatesOnStart', v)} />
          <span>{t('settings.rows.checkUpdatesOnStart')}</span>
        </label>
      )}

      <DialogFooter>
        {state.kind !== 'checking' && state.kind !== 'desktopOnly' && download.kind !== 'downloading' && (
          <Button variant="ghost" size="sm" onClick={checkAgain}>
            <Icon icon={RefreshCw} size={14} />
            {t('updates.checkAgain')}
          </Button>
        )}
        {info?.available && (download.kind === 'failed' || !info.download) && (
          // No installer for this platform, or the download failed: the browser always works.
          <Button variant={info.download ? 'ghost' : 'default'} size="sm" onClick={() => void window.open(info.download?.url ?? info.url, '_blank')}>
            <Icon icon={ExternalLink} size={14} />
            {info.download ? t('updates.openInBrowser') : t('updates.download')}
          </Button>
        )}
        {info?.available && info.download && download.kind === 'downloading' && (
          <Button variant="ghost" size="sm" onClick={cancelUpdateInstaller}>
            <Icon icon={X} size={14} />
            {t('updates.cancelDownload')}
          </Button>
        )}
        {info?.available && info.download && download.kind === 'ready' && (
          <Button size="sm" autoFocus onClick={() => void openUpdateInstaller()}>
            <Icon icon={linux ? FolderOpen : Download} size={14} />
            {linux ? t('updates.showInFolder') : t('updates.installNow')}
          </Button>
        )}
        {info?.available && info.download && (download.kind === 'idle' || download.kind === 'failed') && (
          <Button size="sm" autoFocus onClick={() => void downloadUpdateInstaller()}>
            <Icon icon={Download} size={14} />
            {t('updates.downloadInstaller')}
          </Button>
        )}
        {info?.available ? null : mandatory ? null : (
          <Button size="sm" autoFocus onClick={() => openHelp(null)}>
            {t('common.close')}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
