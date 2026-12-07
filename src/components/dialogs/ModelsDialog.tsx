'use client'

import {
  Ban, ChevronRight, CircleCheck, CircleStop, Cloud, Cpu, Download, ExternalLink, FlaskConical, HardDrive, Info, KeyRound, Pause, RefreshCw, Scale, Search, Trash2, TriangleAlert, X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, Input, InputGroup, InputGroupAddon, InputGroupButton,
  Pagination, PaginationButton, PaginationContent, PaginationEllipsis, PaginationItem, Progress, ScrollArea, ToggleGroup, ToggleGroupItem,
} from '@kivora/nextjs'
import { AI_PROVIDERS, type AiProviderInfo } from '@/ai/providers/registry'
import { CATALOG_FILTERS, filterCatalog, pageButtons, pageOf, type CatalogEntry, type CatalogFilter } from '@/core/ai/model-catalog'
import { useCloudKeys } from '@/hooks/use-cloud-keys'
import { useFormaxApi } from '@/hooks/use-formax-api'
import { checkAiHealth, installAiModel } from '@/lib/ai/generate'
import { toast } from '@/lib/notify/toast'
import { useAiStore } from '@/stores/ai-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useSettingsStore } from '@/stores/settings-store'
import type { RemoteAiProviderId, StoredKeyId } from '@shared/types/ai'
import { formatBytes, formatDuration } from '@shared/cdn/transfer'
import type { ManagedModelEntry, ModelInstallProgress } from '@shared/types/ai-models'
import { CloudKeyForm } from './CloudKeyForm'

const PAGE_SIZE = 4

type Row = CatalogEntry & ({ local: ManagedModelEntry; cloud?: never } | { cloud: AiProviderInfo; local?: never })

/**
 * AI › Manage models: the local models the app runs itself (download, stop, remove) and the
 * optional cloud services (their API key), in one list with search, filters and pages.
 */
export function ModelsDialog() {
  const { t } = useTranslation()
  const open = useDialogStore((s) => s.modelsOpen)
  const setOpen = useDialogStore((s) => s.setModelsOpen)
  const models = useAiStore((s) => s.models)
  const progress = useAiStore((s) => s.installProgress)
  const api = useFormaxApi()
  const keys = useCloudKeys(open)
  const keyStatus = keys.status
  const [query, setQuery] = useState('')
  const paidOn = useSettingsStore((s) => s.values.cloudAiEnabled)
  const [filter, setFilter] = useState<CatalogFilter>('all')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<RemoteAiProviderId | null>(null)

  useEffect(() => {
    if (open) void checkAiHealth()
  }, [open])

  const rows = useMemo<Row[]>(() => {
    const local: Row[] = models.map((m) => ({
      id: m.info.id,
      kind: 'local',
      ready: m.status.state === 'installed',
      searchText: [m.info.name, m.info.provider, t(`aiModels.task.${m.info.task}`), m.info.license.name, t('aiModels.filters.local')].join(' '),
      local: m,
    }))
    const cloud: Row[] = AI_PROVIDERS.filter((p) => p.kind === 'remote').map((p) => ({
      id: p.id,
      kind: 'cloud',
      ready: keyStatus?.configured.includes(p.id as RemoteAiProviderId) ?? false,
      searchText: [p.name, p.id, 'API', t('aiModels.filters.cloud'), capabilities(p, t)].join(' '),
      cloud: p,
    }))
    return [...local, ...cloud]
  }, [models, keyStatus, t])

  const shown = pageOf(filterCatalog(rows, query, filter), page, PAGE_SIZE)
  // Any change of what is listed closes an open key form (it would re-mount and grab the focus).
  const goTo = (p: number) => {
    setPage(p)
    setEditing(null)
  }
  const changeQuery = (q: string) => {
    setQuery(q)
    goTo(1)
  }

  // Each time it opens it starts from the full list.
  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) return
    setQuery('')
    setFilter('all')
    goTo(1)
  }

  const remove = async (id: ManagedModelEntry['info']['id'], name: string) => {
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="models-dialog">
        <DialogHeader>
          <DialogTitle>{t('aiModels.title')}</DialogTitle>
          <DialogDescription>{t('aiModels.description')}</DialogDescription>
        </DialogHeader>

        <div className="models-toolbar">
          <InputGroup size="sm" className="library-search models-search">
            <InputGroupAddon side="left">
              <Icon icon={Search} size={13} />
            </InputGroupAddon>
            <Input size="sm" value={query} placeholder={t('aiModels.search')} aria-label={t('aiModels.search')} onChange={(e) => changeQuery(e.currentTarget.value)} />
            {query && (
              <InputGroupButton side="right" aria-label={t('library.clear')} onClick={() => changeQuery('')}>
                <Icon icon={X} size={12} />
              </InputGroupButton>
            )}
          </InputGroup>
          <ToggleGroup
            type="single"
            value={filter}
            onValueChange={(v) => {
              if (!v) return
              setFilter(v as CatalogFilter)
              goTo(1)
            }}
            className="library-origins"
          >
            {CATALOG_FILTERS.map((f) => (
              <ToggleGroupItem key={f} value={f} size="sm" className="library-chip">
                {t(`aiModels.filters.${f}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <ScrollArea className="models-list">
          {!api && <p className="option-note">{t('project.desktopOnly')}</p>}
          {shown.items.map((row) =>
            row.local ? (
              <LocalModelRow
                key={row.id}
                entry={row.local}
                progress={progress[row.local.info.id]}
                onRemove={remove}
                hf={{ has: keys.configured('huggingface') }}
              />
            ) : (
              <CloudServiceRow
                key={row.id}
                provider={row.cloud}
                off={!paidOn}
                has={row.ready}
                keychain={keys.status?.keychain ?? true}
                editing={editing === row.cloud.id}
                onToggle={() => setEditing((e) => (e === row.cloud.id ? null : (row.cloud.id as RemoteAiProviderId)))}
                onSave={async (id, name, key) => {
                  const ok = await keys.save(id, name, key)
                  if (ok) setEditing(null)
                  return ok
                }}
                onClear={async (id, name) => {
                  await keys.clear(id, name)
                  setEditing(null)
                }}
              />
            ),
          )}
          {!shown.total && <p className="models-empty">{t('aiModels.noMatches')}</p>}
        </ScrollArea>

        <div className="models-footer">
          <span className="models-count">{shown.total ? t('aiModels.range', { from: shown.from, to: shown.to, total: shown.total }) : ''}</span>
          {shown.pages > 1 && (
            <Pagination aria-label={t('aiModels.pages')}>
              <PaginationContent>
                <PaginationItem>
                  <PaginationButton aria-label={t('aiModels.previous')} disabled={shown.page <= 1} onClick={() => goTo(shown.page - 1)}>
                    ‹
                  </PaginationButton>
                </PaginationItem>
                {pageButtons(shown.page, shown.pages).map((p, i) => (
                  <PaginationItem key={p === 'gap' ? `gap${i}` : p}>
                    {p === 'gap' ? (
                      <PaginationEllipsis />
                    ) : (
                      <PaginationButton isActive={p === shown.page} aria-current={p === shown.page ? 'page' : undefined} onClick={() => goTo(p)}>
                        {p}
                      </PaginationButton>
                    )}
                  </PaginationItem>
                ))}
                <PaginationItem>
                  <PaginationButton aria-label={t('aiModels.next')} disabled={shown.page >= shown.pages} onClick={() => goTo(shown.page + 1)}>
                    ›
                  </PaginationButton>
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function capabilities(p: AiProviderInfo, t: (k: string) => string): string {
  const c = p.capabilities
  return [c.text && t('aiModels.caps.text'), c.image && t('aiModels.caps.image'), c.multiview && t('aiModels.caps.multiview'), c.texture && t('aiModels.caps.texture')]
    .filter(Boolean)
    .join(' · ')
}

function LocalModelRow({
  entry: { info, status, compat }, progress: p, onRemove, hf,
}: {
  entry: ManagedModelEntry
  progress: ModelInstallProgress | undefined
  onRemove: (id: ManagedModelEntry['info']['id'], name: string) => Promise<void>
  /** Hugging Face token (models with gated weights). */
  hf: { has: boolean }
}) {
  const { t } = useTranslation()
  const unsupported = compat.level === 'unsupported'
  const installing = status.state === 'installing' || !!p
  return (
    <div className="model-row">
      <Icon icon={Cpu} size={18} className="model-icon" />
      <div className="model-body">
        <div className="model-title">
          <strong>{info.name}</strong>
          <Badge variant="secondary" className="model-badge">{t(`aiModels.task.${info.task}`)}</Badge>
          {info.experimental && (
            <Badge variant="outline" className="model-badge">
              <Icon icon={FlaskConical} size={11} />
              {t('aiModels.experimental')}
            </Badge>
          )}
          {info.license.restrictions.length > 0 && (
            <Badge variant="outline" className="model-badge compat-badge limited">
              <Icon icon={Scale} size={11} />
              {t('aiModels.license.restricted')}
            </Badge>
          )}
          {compat.level !== 'ok' && (
            <Badge variant="outline" className={`model-badge compat-badge ${compat.level}`}>
              <Icon icon={unsupported ? Ban : Info} size={11} />
              {t(`aiModels.compat.level.${compat.level}`)}
            </Badge>
          )}
          {status.state === 'installed' && (
            <span className="model-state ok">
              <Icon icon={CircleCheck} size={12} />
              {status.running ? t('aiModels.running') : t('aiModels.installed')}
            </span>
          )}
        </div>
        <span className="model-meta">
          <Icon icon={HardDrive} size={11} />~{info.diskGb} GB · {t('aiModels.vram', { gb: info.vramGb })}
          {compat.variant && ` · ${t(`aiModels.compat.backends.${compat.variant.backend}`)}${compat.gpu ? ` (${compat.gpu.name})` : ''}`}
        </span>
        {/* Licence and compatibility notes stay folded; open by default only when the model cannot be installed. */}
        <details className="model-details" open={unsupported || undefined}>
          <summary>
            <Icon icon={ChevronRight} size={12} className="model-details-chevron" />
            {t('aiModels.details', { count: info.license.restrictions.length + compat.issues.length })}
          </summary>
          <span className="model-meta">
            <Icon icon={Info} size={11} />
            <span>
              {t('aiModels.basedOn')}: {info.upstream}
            </span>
          </span>
          <span className="model-meta">
            <Icon icon={Scale} size={11} />
            <span>
              {t('aiModels.license.label')}:{' '}
              <a href={info.license.url} target="_blank" rel="noreferrer">
                {info.license.name}
              </a>
            </span>
          </span>
          {(info.license.restrictions.length > 0 || compat.issues.length > 0) && (
            <ul className="compat-issues">
              {info.license.restrictions.map((r) => (
                <li key={r} className="warn">
                  <Icon icon={Scale} size={11} />
                  <span>{t(`aiModels.license.restriction.${r}`)}</span>
                </li>
              ))}
              {compat.issues.map((issue) => (
                <li key={issue.key} className={issue.severity}>
                  <Icon icon={issue.severity === 'block' ? Ban : TriangleAlert} size={11} />
                  <span>{t(`aiModels.compat.${issue.key}`, issue.params ?? {})}</span>
                </li>
              ))}
            </ul>
          )}
        </details>
        {info.hfGated && status.state !== 'installed' && (
          <div className="model-hf">
            <span className="model-meta">
              <Icon icon={KeyRound} size={11} />
              <span>
                {t('aiModels.hf.needs')}{' '}
                <a href={`https://huggingface.co/${info.hfGated.repo}`} target="_blank" rel="noreferrer">
                  {t('aiModels.hf.accept')}
                </a>
                {' · '}
                {hf.has ? <span className="model-state ok">{t('aiModels.hf.saved')}</span> : t('aiModels.hf.missing')}
              </span>
              <button type="button" className="link-button" onClick={() => {
                  useDialogStore.getState().setModelsOpen(false)
                  useDialogStore.getState().setSettingsOpen(true, 'ai')
                }}>
                {hf.has ? t('aiModels.hf.edit') : t('aiModels.hf.add')}
              </button>
            </span>
          </div>
        )}
        {installing && (
          <div className="model-progress">
            <span>{p ? `${t('aiModels.step', { step: p.step, steps: p.steps })} · ${t(p.stepKey)}` : t('aiModels.preparing')}</span>
            <Progress size="sm" value={p ? ((p.step - 1 + (p.progress ?? 0)) / p.steps) * 100 : undefined} />
            {p?.download && p.download.total > 0 && (
              <span className="model-download">
                {t(p.download.etaSeconds != null && p.download.etaSeconds > 0 ? 'aiModels.downloadDetail' : 'aiModels.downloadDetailNoEta', {
                  received: formatBytes(p.download.received),
                  total: formatBytes(p.download.total),
                  speed: formatBytes(Math.round(p.download.bytesPerSecond)),
                  eta: formatDuration(p.download.etaSeconds ?? 0),
                })}
              </span>
            )}
          </div>
        )}
        {!installing && status.update && (
          <p className="model-update">
            <Icon icon={RefreshCw} size={12} />
            {t('aiModels.filesUpdate', { version: status.update.version, size: formatBytes(status.update.bytes) })}
          </p>
        )}
        {status.state === 'outdated' && (
          <p className="model-error">
            <Icon icon={TriangleAlert} size={12} />
            {t('aiModels.outdated')}
          </p>
        )}
        {status.state === 'error' && (
          <p className="model-error">
            <Icon icon={TriangleAlert} size={12} />
            <span>
              {t('aiModels.error')}: {status.error?.split('\n')[0]}
            </span>
          </p>
        )}
      </div>
      <div className="model-actions">
        {installing ? (
          <>
            {/* Pause keeps what is downloaded (installing again continues); cancel throws it away. */}
            {p?.download && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  window.formax?.ai.models.cancel(info.id)
                  toast.info(t('aiModels.paused', { name: info.name }))
                }}
              >
                <Icon icon={Pause} size={13} /> {t('aiModels.pause')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => window.formax?.ai.models.cancel(info.id, true)}>
              <Icon icon={X} size={13} /> {t('common.cancel')}
            </Button>
          </>
        ) : status.state === 'installed' ? (
          <>
            {status.update && (
              <Button size="sm" onClick={() => void installAiModel(info.id, info.name, { licenseAccepted: true })}>
                <Icon icon={Download} size={13} /> {t('aiModels.update')}
              </Button>
            )}
            {status.running && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  window.formax?.ai.models.stop(info.id)
                  void checkAiHealth()
                }}
              >
                <Icon icon={CircleStop} size={13} /> {t('aiModels.stop')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void onRemove(info.id, info.name)}>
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
}

function CloudServiceRow({
  provider, off, has, keychain, editing, onToggle, onSave, onClear,
}: {
  provider: AiProviderInfo
  /** Paid models are turned off: shown dimmed, the key can still be edited. */
  off: boolean
  has: boolean
  keychain: boolean
  editing: boolean
  onToggle: () => void
  onSave: (id: StoredKeyId, name: string, key: string) => Promise<boolean>
  onClear: (id: StoredKeyId, name: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const id = provider.id as RemoteAiProviderId
  return (
    <div className={off ? 'model-row muted' : 'model-row'}>
      <Icon icon={Cloud} size={18} className="model-icon" />
      <div className="model-body">
        <div className="model-title">
          <strong>{provider.name}</strong>
          <Badge variant="secondary" className="model-badge">{t('aiModels.cloudBadge')}</Badge>
          {off && <span className="model-state">{t('aiModels.paidOffBadge')}</span>}
          <span className={has ? 'model-state ok' : 'model-state'}>
            <Icon icon={has ? CircleCheck : KeyRound} size={12} />
            {has ? t('settings.cloud.configured') : t('settings.cloud.missing')}
          </span>
        </div>
        <span className="model-meta">{capabilities(provider, t)}</span>
        {editing && (
          <div className="model-cloud-edit">
            {keychain ? (
              <>
                <CloudKeyForm id={id} name={provider.name} has={has} onSave={onSave} onClear={onClear} autoFocus />
                <span className="model-meta">
                  <Icon icon={ExternalLink} size={11} />
                  <a href={provider.docsUrl} target="_blank" rel="noreferrer">
                    {t('aiModels.getKey', { name: provider.name })}
                  </a>
                </span>
                <p className="option-note">{t('aiModels.cloudNote')}</p>
              </>
            ) : (
              <p className="model-error">
                <Icon icon={TriangleAlert} size={12} />
                {t('settings.cloud.noKeychain')}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="model-actions">
        <Button size="sm" variant={editing ? 'ghost' : has ? 'ghost' : 'outline'} onClick={onToggle} aria-expanded={editing}>
          <Icon icon={editing ? X : KeyRound} size={13} /> {editing ? t('common.close') : has ? t('aiModels.editApi') : t('aiModels.configureApi')}
        </Button>
      </div>
    </div>
  )
}
