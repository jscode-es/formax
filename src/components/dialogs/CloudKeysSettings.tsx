'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button, Input } from '@kivora/nextjs'
import { useTranslation } from 'react-i18next'
import { AI_PROVIDERS } from '@/ai/providers/registry'
import { useFormaxApi } from '@/hooks/use-formax-api'
import { checkAiHealth } from '@/lib/ai/generate'
import { toast } from '@/lib/notify/toast'
import type { RemoteAiProviderId } from '@shared/types/ai'

const REMOTE = AI_PROVIDERS.filter((p) => p.kind === 'remote')

/**
 * Settings › AI › Cloud services (ADR 0023): the user's own API keys. Typed here, sent once to the
 * main process, which encrypts them with the OS keychain; this panel only ever learns whether a
 * key exists, never reads it back.
 */
export function CloudKeys() {
  const { t } = useTranslation()
  const api = useFormaxApi()
  const [status, setStatus] = useState<{ keychain: boolean; configured: RemoteAiProviderId[] } | null>(null)
  const [drafts, setDrafts] = useState<Partial<Record<RemoteAiProviderId, string>>>({})

  const refresh = useCallback(() => {
    if (!api) return
    // A failed call (or, in development, a preload older than the page) leaves the panel usable.
    let pending: Promise<{ keychain: boolean; configured: RemoteAiProviderId[] }>
    try {
      pending = api.ai.keys.status()
    } catch {
      return
    }
    pending.then(setStatus, () => setStatus(null))
  }, [api])
  useEffect(refresh, [refresh])

  if (!api) return <p className="settings-value">{t('project.desktopOnly')}</p>
  if (status && !status.keychain) return <p className="settings-value">{t('settings.cloud.noKeychain')}</p>

  const save = async (id: RemoteAiProviderId, name: string) => {
    const key = drafts[id]?.trim()
    if (!key) return
    try {
      await api.ai.keys.set(id, key)
      setDrafts((d) => ({ ...d, [id]: '' }))
      toast.success(t('settings.cloud.saved', { name }))
      refresh()
      void checkAiHealth()
    } catch {
      toast.error(t('settings.cloud.invalid'))
    }
  }
  const clear = async (id: RemoteAiProviderId, name: string) => {
    await api.ai.keys.clear(id)
    toast.info(t('settings.cloud.removed', { name }))
    refresh()
    void checkAiHealth()
  }

  return (
    <div className="cloud-keys">
      <p className="settings-value">{t('settings.cloud.note')}</p>
      <table className="settings-table">
        <tbody>
          {REMOTE.map((p) => {
            const id = p.id as RemoteAiProviderId
            const has = status?.configured.includes(id) ?? false
            return (
              <tr key={id}>
                <td>
                  <a href={p.docsUrl} target="_blank" rel="noreferrer">
                    {p.name}
                  </a>
                  <div className="settings-value">{has ? t('settings.cloud.configured') : t('settings.cloud.missing')}</div>
                </td>
                <td>
                  <Input
                    type="password"
                    value={drafts[id] ?? ''}
                    onChange={(e) => setDrafts((d) => ({ ...d, [id]: e.currentTarget.value }))}
                    placeholder={has ? t('settings.cloud.replacePlaceholder') : t('settings.cloud.placeholder')}
                    aria-label={t('settings.cloud.keyFor', { name: p.name })}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={500}
                  />
                </td>
                <td className="cloud-keys-actions">
                  <Button size="sm" variant="outline" disabled={!drafts[id]?.trim()} onClick={() => void save(id, p.name)}>
                    {t('settings.cloud.save')}
                  </Button>
                  {has && (
                    <Button size="sm" variant="ghost" onClick={() => void clear(id, p.name)}>
                      {t('settings.cloud.remove')}
                    </Button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
