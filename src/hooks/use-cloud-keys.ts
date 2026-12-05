'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormaxApi } from '@/hooks/use-formax-api'
import { checkAiHealth } from '@/lib/ai/generate'
import { toast } from '@/lib/notify/toast'
import type { RemoteAiProviderId } from '@shared/types/ai'

export interface CloudKeyStatus {
  keychain: boolean
  configured: RemoteAiProviderId[]
}

/**
 * API keys of the cloud services (ADR 0023), shared by Settings › AI and AI › Manage models.
 * Keys go once to the main process, which encrypts them; this hook only learns which exist.
 */
export function useCloudKeys(active = true) {
  const { t } = useTranslation()
  const api = useFormaxApi()
  const [status, setStatus] = useState<CloudKeyStatus | null>(null)

  const refresh = useCallback(() => {
    if (!api || !active) return
    // A failed call (or, in development, a preload older than the page) leaves the panels usable.
    let pending: Promise<CloudKeyStatus>
    try {
      pending = api.ai.keys.status()
    } catch {
      return
    }
    pending.then(setStatus, () => setStatus(null))
  }, [api, active])
  useEffect(refresh, [refresh])

  /** True when saved. */
  const save = useCallback(
    async (id: RemoteAiProviderId, name: string, key: string): Promise<boolean> => {
      if (!api || !key.trim()) return false
      try {
        await api.ai.keys.set(id, key.trim())
      } catch {
        toast.error(t('settings.cloud.invalid'))
        return false
      }
      toast.success(t('settings.cloud.saved', { name }))
      refresh()
      void checkAiHealth()
      return true
    },
    [api, refresh, t],
  )

  const clear = useCallback(
    async (id: RemoteAiProviderId, name: string) => {
      if (!api) return
      await api.ai.keys.clear(id)
      toast.info(t('settings.cloud.removed', { name }))
      refresh()
      void checkAiHealth()
    },
    [api, refresh, t],
  )

  return { api, status, configured: (id: RemoteAiProviderId) => status?.configured.includes(id) ?? false, save, clear }
}
