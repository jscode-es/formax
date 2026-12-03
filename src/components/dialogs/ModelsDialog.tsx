'use client'

import { Ban, CircleCheck, CircleStop, Cloud, Cpu, Download, FlaskConical, HardDrive, Info, Scale, Trash2, TriangleAlert, X } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, Progress, ScrollArea,
} from '@kivora/nextjs'
import { AI_PROVIDERS } from '@/ai/providers/registry'
import { useFormaxApi } from '@/hooks/use-formax-api'
import { checkAiHealth, installAiModel } from '@/lib/ai/generate'
import { useAiStore } from '@/stores/ai-store'
import { useDialogStore } from '@/stores/dialog-store'
import { HardwareSummary } from './HardwareSummary'

/** AI › Models: download, install, stop and remove the local models the app runs itself. */
export function ModelsDialog() {
  const { t } = useTranslation()
  const open = useDialogStore((s) => s.modelsOpen)
  const setOpen = useDialogStore((s) => s.setModelsOpen)
  const models = useAiStore((s) => s.models)
  const progress = useAiStore((s) => s.installProgress)
  const api = useFormaxApi()

  useEffect(() => {
    if (open) void checkAiHealth()
  }, [open])

  const remove = async (id: (typeof models)[number]['info']['id'], name: string) => {
    const ok = await useDialogStore.getState().askConfirm({
      title: t('aiModels.removeTitle', { name }),
      description: t('aiModels.removeDescription'),
      confirmLabel: t('aiModels.remove'),
      danger: true,
    })
    if (!ok) return
    await window.formax?.ai.models.remove(id)
    void checkAiHealth()
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="models-dialog">
        <DialogHeader>
          <DialogTitle>{t('aiModels.title')}</DialogTitle>
          <DialogDescription>{t('aiModels.description')}</DialogDescription>
        </DialogHeader>
        <ScrollArea className="models-list">
          {!api && <p className="option-note">{t('project.desktopOnly')}</p>}
          <HardwareSummary refreshKey={open} />
          {models.map(({ info, status, compat }) => {
            const unsupported = compat.level === 'unsupported'
            const p = progress[info.id]
            const installing = status.state === 'installing' || !!p
            return (
              <div key={info.id} className="model-row">
                <Icon icon={Cpu} size={18} className="model-icon" />
                <div className="model-body">
                  <div className="model-title">
                    <strong>{info.name}</strong>
                    <Badge variant="secondary">{t(`aiModels.task.${info.task}`)}</Badge>
                    {info.experimental && (
                      <Badge variant="outline">
                        <Icon icon={FlaskConical} size={11} /> {t('aiModels.experimental')}
                      </Badge>
                    )}
                    {info.license.restrictions.length > 0 && (
                      <Badge variant="outline" className="compat-badge limited">
                        <Icon icon={Scale} size={11} /> {t('aiModels.license.restricted')}
                      </Badge>
                    )}
                    {compat.level !== 'ok' && (
                      <Badge variant="outline" className={`compat-badge ${compat.level}`}>
                        <Icon icon={unsupported ? Ban : Info} size={11} /> {t(`aiModels.compat.level.${compat.level}`)}
                      </Badge>
                    )}
                    {status.state === 'installed' && (
                      <span className="model-state ok">
                        <Icon icon={CircleCheck} size={12} /> {status.running ? t('aiModels.running') : t('aiModels.installed')}
                      </span>
                    )}
                  </div>
                  <span className="model-meta">
                    <Icon icon={HardDrive} size={11} /> ~{info.diskGb} GB · {t('aiModels.vram', { gb: info.vramGb })}
                    {compat.variant && ` · ${t(`aiModels.compat.backends.${compat.variant.backend}`)}${compat.gpu ? ` (${compat.gpu.name})` : ''}`}
                  </span>
                  <span className="model-meta">
                    <Icon icon={Scale} size={11} /> {t('aiModels.license.label')}:{' '}
                    <a href={info.license.url} target="_blank" rel="noreferrer">{info.license.name}</a>
                  </span>
                  {info.license.restrictions.length > 0 && (
                    <ul className="compat-issues">
                      {info.license.restrictions.map((r) => (
                        <li key={r} className="warn">
                          <Icon icon={Scale} size={11} />
                          {t(`aiModels.license.restriction.${r}`)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {compat.issues.length > 0 && (
                    <ul className="compat-issues">
                      {compat.issues.map((issue) => (
                        <li key={issue.key} className={issue.severity}>
                          <Icon icon={issue.severity === 'block' ? Ban : TriangleAlert} size={11} />
                          {t(`aiModels.compat.${issue.key}`, issue.params ?? {})}
                        </li>
                      ))}
                    </ul>
                  )}
                  {installing && (
                    <div className="model-progress">
                      <span>
                        {p ? `${t('aiModels.step', { step: p.step, steps: p.steps })} · ${t(p.stepKey)}` : t('aiModels.preparing')}
                      </span>
                      <Progress size="sm" value={p ? ((p.step - 1 + (p.progress ?? 0)) / p.steps) * 100 : undefined} />
                    </div>
                  )}
                  {status.state === 'outdated' && (
                    <p className="model-error">
                      <Icon icon={TriangleAlert} size={12} /> {t('aiModels.outdated')}
                    </p>
                  )}
                  {status.state === 'error' && (
                    <p className="model-error">
                      <Icon icon={TriangleAlert} size={12} /> {t('aiModels.error')}: {status.error?.split('\n')[0]}
                    </p>
                  )}
                </div>
                <div className="model-actions">
                  {installing ? (
                    <Button size="sm" variant="ghost" onClick={() => window.formax?.ai.models.cancel(info.id)}>
                      <Icon icon={X} size={13} /> {t('common.cancel')}
                    </Button>
                  ) : status.state === 'installed' ? (
                    <>
                      {status.running && (
                        <Button size="sm" variant="ghost" onClick={() => { window.formax?.ai.models.stop(info.id); void checkAiHealth() }}>
                          <Icon icon={CircleStop} size={13} /> {t('aiModels.stop')}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => void remove(info.id, info.name)}>
                        <Icon icon={Trash2} size={13} /> {t('aiModels.remove')}
                      </Button>
                    </>
                  ) : unsupported && status.state === 'not-installed' ? (
                    <Button size="sm" variant="ghost" disabled title={t('aiModels.compat.useCloud')}>
                      <Icon icon={Ban} size={13} /> {t('aiModels.compat.notAvailable')}
                    </Button>
                  ) : (
                    <Button size="sm" disabled={unsupported} onClick={() => void installAiModel(info.id, info.name)}>
                      <Icon icon={Download} size={13} /> {status.state === 'error' ? t('aiModels.retry') : status.state === 'outdated' ? t('aiModels.update') : t('aiModels.download')}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}

          <h3 className="models-section">{t('aiModels.remoteTitle')}</h3>
          {AI_PROVIDERS.filter((p) => p.kind === 'remote').map((p) => (
            <div key={p.id} className="model-row muted">
              <Icon icon={Cloud} size={18} className="model-icon" />
              <div className="model-body">
                <div className="model-title">
                  <strong>{p.name}</strong>
                  <Badge variant="secondary">{t('aiModels.pending')}</Badge>
                </div>
                <span className="model-meta">{t('aiModels.remoteNote')}</span>
              </div>
            </div>
          ))}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
