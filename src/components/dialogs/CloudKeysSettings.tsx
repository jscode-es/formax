'use client'

import { useState } from 'react'
import { Button, Input } from '@kivora/nextjs'
import { useTranslation } from 'react-i18next'
import { AI_PROVIDERS } from '@/ai/providers/registry'
import { useCloudKeys } from '@/hooks/use-cloud-keys'
import type { RemoteAiProviderId } from '@shared/types/ai'

const REMOTE = AI_PROVIDERS.filter((p) => p.kind === 'remote')

/** One service's API key: type a new one to save or replace it, or remove it. Never shows the stored key. */
export function CloudKeyForm({
  id, name, has, onSave, onClear, autoFocus,
}: {
  id: RemoteAiProviderId
  name: string
  has: boolean
  onSave: (id: RemoteAiProviderId, name: string, key: string) => Promise<boolean>
  onClear: (id: RemoteAiProviderId, name: string) => Promise<void>
  autoFocus?: boolean
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const submit = async () => {
    if (await onSave(id, name, draft)) setDraft('')
  }
  return (
    <form
      className="cloud-key-form"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Input
        type="password"
        value={draft}
        onChange={(e) => setDraft(e.currentTarget.value)}
        placeholder={has ? t('settings.cloud.replacePlaceholder') : t('settings.cloud.placeholder')}
        aria-label={t('settings.cloud.keyFor', { name })}
        autoComplete="off"
        spellCheck={false}
        maxLength={500}
        autoFocus={autoFocus}
      />
      <Button type="submit" size="sm" variant="outline" disabled={!draft.trim()}>
        {t('settings.cloud.save')}
      </Button>
      {has && (
        <Button type="button" size="sm" variant="ghost" onClick={() => void onClear(id, name)}>
          {t('settings.cloud.remove')}
        </Button>
      )}
    </form>
  )
}

/**
 * Settings › AI › Cloud services (ADR 0023): the user's own API keys. Typed here, sent once to the
 * main process, which encrypts them with the OS keychain; this panel only learns whether a key exists.
 */
export function CloudKeys() {
  const { t } = useTranslation()
  const { api, status, configured, save, clear } = useCloudKeys()

  if (!api) return <p className="settings-value">{t('project.desktopOnly')}</p>
  if (status && !status.keychain) return <p className="settings-value">{t('settings.cloud.noKeychain')}</p>

  return (
    <div className="cloud-keys">
      <p className="settings-value">{t('settings.cloud.note')}</p>
      <table className="settings-table">
        <tbody>
          {REMOTE.map((p) => {
            const id = p.id as RemoteAiProviderId
            const has = configured(id)
            return (
              <tr key={id}>
                <td>
                  <a href={p.docsUrl} target="_blank" rel="noreferrer">
                    {p.name}
                  </a>
                  <div className="settings-value">{has ? t('settings.cloud.configured') : t('settings.cloud.missing')}</div>
                </td>
                <td>
                  <CloudKeyForm id={id} name={p.name} has={has} onSave={save} onClear={clear} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
