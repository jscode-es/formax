'use client'

import { useState } from 'react'
import { Button, Switch } from '@kivora/nextjs'
import { useTranslation } from 'react-i18next'
import { catalogStatus, type CatalogEntry, type CatalogResult } from '@shared/types/plugin-catalog'
import { useFormaxApi } from '@/hooks/use-formax-api'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { loadPlugins, localizedText, openPluginsFolder, setPluginEnabled } from '@/lib/plugins/plugin-manager'
import { usePluginStore } from '@/stores/plugin-store'
import { useSettingsStore } from '@/stores/settings-store'

/** Settings › Plugins: master switch, folder, and one row per plugin found (B17.1). */
export function PluginsFolderControl() {
  const { t } = useTranslation()
  return (
    <div className="settings-inline">
      <Button size="sm" variant="outline" onClick={openPluginsFolder}>
        {t('plugins.openFolder')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => void loadPlugins()}>
        {t('plugins.reload')}
      </Button>
    </div>
  )
}

export function PluginsList() {
  const { t, i18n } = useTranslation()
  const plugins = usePluginStore((s) => s.plugins)
  const errors = usePluginStore((s) => s.errors)
  const enabled = useSettingsStore((s) => s.values.pluginsEnabled)
  const disabled = useSettingsStore((s) => s.values.disabledPlugins)
  if (!plugins.length && !errors.length) return <p className="settings-value">{t('plugins.none')}</p>
  return (
    <table className="settings-table">
      <thead>
        <tr>
          <th>{t('plugins.name')}</th>
          <th>{t('plugins.permissions')}</th>
          <th>{t('plugins.status')}</th>
          <th aria-label={t('plugins.enabled')} />
        </tr>
      </thead>
      <tbody>
        {plugins.map((p) => (
          <tr key={p.manifest.id}>
            <td>
              <strong>{localizedText(p.manifest.name, i18n.language)}</strong> <span className="settings-value mono">{p.manifest.version}</span>
              <br />
              <span className="settings-value">
                {localizedText(p.manifest.description, i18n.language)}
                {p.manifest.author ? ` · ${p.manifest.author}` : ''} · {t(`plugins.source.${p.source}`)}
                {p.source === 'user' && ` · ${t(`plugins.trust.${p.trust}`, { key: p.keyId ?? '' })}`}
              </span>
            </td>
            <td>{p.manifest.permissions.length ? p.manifest.permissions.map((perm) => t(`plugins.perm.${perm}`)).join(', ') : '—'}</td>
            <td title={p.error}>{p.state === 'error' ? t('plugins.state.error', { error: p.error ?? '' }) : t(`plugins.state.${p.state}`, { count: p.commands.length })}</td>
            <td>
              <Switch
                checked={!disabled.includes(p.manifest.id)}
                disabled={!enabled}
                aria-label={t('plugins.enabled')}
                onCheckedChange={(on) => setPluginEnabled(p.manifest.id, on)}
              />
            </td>
          </tr>
        ))}
        {errors.map((e) => (
          <tr key={e.folder}>
            <td className="mono">{e.folder}</td>
            <td>—</td>
            <td colSpan={2}>{t('plugins.state.error', { error: e.error })}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Settings › Plugins › Catalog (ADR 0021): asked for only when the user opens it (no network
 * otherwise). Installing names the plugin id; the main process downloads and checks the files.
 */
export function PluginsCatalog() {
  const { t, i18n } = useTranslation()
  const api = useFormaxApi()
  const plugins = usePluginStore((s) => s.plugins)
  const [result, setResult] = useState<CatalogResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = async () => {
    if (!api) return
    setLoading(true)
    try {
      setResult(await api.plugins.catalog())
    } catch (err) {
      setResult({ plugins: [], error: err instanceof Error ? err.message : String(err) })
    } finally {
      setLoading(false)
    }
  }

  const act = async (entry: CatalogEntry, action: 'install' | 'uninstall') => {
    if (!api) return
    const name = localizedText(entry.name, i18n.language)
    const perms = entry.permissions.length ? entry.permissions.map((p) => t(`plugins.perm.${p}`)).join(', ') : t('plugins.catalog.noPermissions')
    const signed = entry.files.some((f) => f.path === 'plugin.sig')
    const ok = await useDialogStore.getState().askConfirm(
      action === 'install'
        ? {
            title: t('plugins.catalog.installTitle', { name }),
            description: [t('plugins.catalog.installPermissions', { perms }), t(signed ? 'plugins.catalog.signedNote' : 'plugins.catalog.unsignedNote')].join('\n\n'),
            confirmLabel: t('plugins.catalog.install'),
          }
        : { title: t('plugins.catalog.uninstallTitle', { name }), confirmLabel: t('plugins.catalog.uninstall'), danger: true },
    )
    if (!ok) return
    setBusyId(entry.id)
    try {
      await (action === 'install' ? api.plugins.install(entry.id) : api.plugins.uninstall(entry.id))
      await loadPlugins()
      toast.success(t(action === 'install' ? 'plugins.catalog.installed' : 'plugins.catalog.uninstalled', { name }))
    } catch (err) {
      console.error(err)
      toast.error(t('plugins.catalog.failed', { name, error: err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err) }))
    } finally {
      setBusyId(null)
    }
  }

  if (!api) return <p className="settings-value">{t('project.desktopOnly')}</p>
  if (!result)
    return (
      <div className="settings-inline">
        <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
          {loading ? t('plugins.catalog.loading') : t('plugins.catalog.open')}
        </Button>
        <span className="settings-value">{t('plugins.catalog.hint')}</span>
      </div>
    )
  return (
    <div className="plugins-catalog">
      <div className="settings-inline">
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load()}>
          {loading ? t('plugins.catalog.loading') : t('plugins.catalog.refresh')}
        </Button>
        {result.error && <span className="settings-value">{t('plugins.catalog.offline', { error: result.error })}</span>}
      </div>
      {!result.error && !result.plugins.length && <p className="settings-value">{t('plugins.catalog.empty')}</p>}
      {result.plugins.length > 0 && (
        <table className="settings-table">
          <thead>
            <tr>
              <th>{t('plugins.name')}</th>
              <th>{t('plugins.permissions')}</th>
              <th aria-label={t('plugins.status')} />
            </tr>
          </thead>
          <tbody>
            {result.plugins.map((entry) => {
              const local = plugins.find((p) => p.manifest.id === entry.id)
              const status = catalogStatus(entry, local ? { version: local.manifest.version, source: local.source } : undefined)
              const busy = busyId === entry.id
              return (
                <tr key={entry.id}>
                  <td>
                    <strong>{localizedText(entry.name, i18n.language)}</strong> <span className="settings-value mono">{entry.version}</span>
                    <br />
                    <span className="settings-value">
                      {localizedText(entry.description, i18n.language)}
                      {entry.author ? ` · ${entry.author}` : ''} ·{' '}
                      {t(entry.files.some((f) => f.path === 'plugin.sig') ? 'plugins.catalog.signed' : 'plugins.catalog.unsigned')}
                    </span>
                  </td>
                  <td>{entry.permissions.length ? entry.permissions.map((perm) => t(`plugins.perm.${perm}`)).join(', ') : '—'}</td>
                  <td className="plugins-catalog-actions">
                    {status === 'builtin' ? (
                      <span className="settings-value">{t('plugins.catalog.builtin')}</span>
                    ) : status === 'installed' ? (
                      <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => void act(entry, 'uninstall')}>
                        {busy ? t('plugins.catalog.working') : t('plugins.catalog.uninstall')}
                      </Button>
                    ) : (
                      <Button size="sm" disabled={busyId !== null} onClick={() => void act(entry, 'install')}>
                        {busy ? t('plugins.catalog.working') : t(status === 'update' ? 'plugins.catalog.update' : 'plugins.catalog.install')}
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
