'use client'

import { useState } from 'react'
import { Button, Input } from '@kivora/nextjs'
import { useTranslation } from 'react-i18next'
import type { RemoteAiProviderId } from '@shared/types/ai'

/** One cloud service's API key (AI › Manage models, ADR 0023): type a new one to save or replace it, or remove it. Never shows the stored key. */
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
