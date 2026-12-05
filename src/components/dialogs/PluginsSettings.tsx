'use client'

import { Button, Switch } from '@kivora/nextjs'
import { useTranslation } from 'react-i18next'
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
