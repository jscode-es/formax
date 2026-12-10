'use client'

import {
  Box, Clapperboard, Cpu, Database, Gauge, Hammer, Info, Keyboard, Palette, Puzzle, RotateCcw, Search, SlidersHorizontal, Sparkles, type LucideIcon,
} from 'lucide-react'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogTitle, Icon, Input, ScrollArea, Switch, Tabs, TabsList, TabsTrigger } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
import { toast } from '@/lib/notify/toast'
import { NumberInput } from '@/components/ui/NumberInput'
import { refreshAgents } from '@/lib/agent/agent-session'
import { downloadLocalLlm, llmUsable, refreshLocalLlm } from '@/lib/ai/local-llm'
import { isPaidModel, setCloudAiEnabled } from '@/lib/ai/cloud-switch'
import { executeCommand } from '@/lib/commands/app-commands'
import { commandLabels } from '@/lib/commands/palette'
import { comboFromEvent, effectiveKeymap, getKeymapWithDisabled, isModifierOnly, keyConflicts, type EffectiveBinding } from '@/lib/keymap/keymap'
import { resetSettings } from '@/lib/settings/persistence'
import { ACCENTS, SHADING_CHOICES, type SettingKey, type Settings } from '@/lib/settings/schema'
import { useAssistantStore } from '@/stores/assistant-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useOptionsStore } from '@/stores/options-store'
import { useSettingsStore } from '@/stores/settings-store'
import { WORKSPACE_IDS } from '@/workspaces/registry'
import type { AppInfo } from '@shared/types/formax-api'
import { HardwareSummary } from './HardwareSummary'
import { AI_PROVIDERS } from '@/ai/providers/registry'
import { PluginsCatalog, PluginsFolderControl, PluginsList } from './PluginsSettings'
import { AgentModelPicker } from '@/components/assistant/AgentModelPicker'
import { SystemMonitor } from '@/components/settings/SystemMonitor'
import { LANGUAGES } from '@shared/i18n/languages'

interface Row {
  id: string
  /** Text used by the search box (label + description, already translated). */
  label: string
  description?: string
  control?: ReactNode
  /** Full-width content instead of a label/control row (tables). */
  block?: ReactNode
  /** Tab of its section it is shown in (sections with `tabs`). */
  tab?: string
}


interface Section {
  id: string
  icon: LucideIcon
  group: number
  rows: Row[]
  /** Horizontal tabs inside the section (labels: settings.tabs.<id>); rows pick one with `tab`. */
  tabs?: string[]
}

/** Controls bound to one setting. */
function useSetting<K extends SettingKey>(key: K): [Settings[K], (v: Settings[K]) => void] {
  const value = useSettingsStore((s) => s.values[key])
  return [value, (v) => useSettingsStore.getState().set(key, v)]
}

function SelectSetting<K extends SettingKey>({ k, options }: { k: K; options: { value: Settings[K] & string; label: string }[] }) {
  const [value, set] = useSetting(k)
  return (
    <div className="settings-select">
      <AppSelect
        isSearchable={false}
        options={options}
        value={options.find((o) => o.value === value) ?? null}
        onChange={(o) => o && set(o.value as Settings[K])}
        menuPlacement="auto"
      />
    </div>
  )
}

function SwitchSetting({ k }: { k: 'reduceMotion' | 'viewportGrid' | 'viewportOrthographic' | 'localLlmAuto' | 'systemNotifications' | 'checkUpdatesOnStart' | 'pluginsEnabled' | 'showOnboarding' }) {
  const [value, set] = useSetting(k)
  return <Switch checked={value} onCheckedChange={set} />
}

function NumberSetting({ k, min, max, step, unit }: { k: 'sculptUndoMb' | 'sculptHeavyMillions' | 'workers' | 'logKeepSessions' | 'logMaxSessionMb' | 'reviewAttempts'; min: number; max: number; step: number; unit?: string }) {
  const { t } = useTranslation()
  const [value, set] = useSetting(k)
  return <NumberInput className="settings-number" value={value} min={min} max={max} step={step} unit={unit} ariaLabel={t(`settings.rows.${k}`)} onCommit={set} />
}

/** Settings › AI: the assistant's local model (status, download, remove). */
function LocalLlmControl() {
  const { t } = useTranslation()
  const llm = useAssistantStore((s) => s.llm)
  useEffect(() => {
    void refreshLocalLlm()
  }, [])
  if (!llm) return <span className="settings-value">—</span>
  const remove = async () => {
    const ok = await useDialogStore.getState().askConfirm({
      title: t('settings.llm.remove'),
      description: t('settings.llm.removeConfirm', { size: (llm.model.sizeBytes / 1e9).toFixed(1) }),
      confirmLabel: t('settings.llm.remove'),
      danger: true,
    })
    if (!ok) return
    await window.formax?.llm.remove()
    await refreshLocalLlm()
  }
  return (
    <div className="settings-inline">
      <span className="settings-value">{t(`settings.llm.${llm.state}`)}</span>
      {(llm.state === 'missing' || llm.state === 'error') && (
        <Button size="sm" variant="outline" onClick={() => void downloadLocalLlm()}>
          {t('settings.llm.download')}
        </Button>
      )}
      {(llm.state === 'ready' || llm.state === 'running') && (
        <Button size="sm" variant="ghost" onClick={() => void remove()}>
          {t('settings.llm.remove')}
        </Button>
      )}
    </div>
  )
}

/** Settings › AI: which assistant model (ADR 0044). Unsupported tiers are listed but disabled. */
function LocalLlmModelSelect() {
  const { t } = useTranslation()
  const [value, set] = useSetting('localLlmModel')
  const llm = useAssistantStore((s) => s.llm)
  const gb = (b: number) => (b / 1e9).toFixed(1)
  const autoName = value === 'auto' ? llm?.model.name : undefined
  const options = [
    { value: 'auto' as const, label: autoName ? `${t('settings.llm.auto')} · ${autoName}` : t('settings.llm.auto') },
    ...(llm?.options ?? []).map((o) => ({
      value: o.tier,
      label: [o.name, `${gb(o.sizeBytes)} GB`, o.vision ? t('settings.llm.vision') : null, o.installed ? t('settings.llm.ready') : null, o.fit.reason ? t(`settings.llm.fit.${o.fit.reason}`) : null].filter(Boolean).join(' · '),
      isDisabled: o.fit.level === 'unsupported' && value !== o.tier,
    })),
  ]
  const change = async (next: (typeof options)[number]['value']) => {
    set(next)
    const status = await refreshLocalLlm()
    if (status && !llmUsable(status) && status.state !== 'downloading') {
      const ok = await useDialogStore.getState().askConfirm({
        title: t('settings.llm.download'),
        description: t('settings.llm.downloadConfirm', { name: status.model.name, size: gb(status.model.sizeBytes) }),
        confirmLabel: t('settings.llm.download'),
      })
      if (ok) void downloadLocalLlm()
    }
  }
  return (
    <div className="settings-select">
      <AppSelect isSearchable={false} options={options} value={options.find((o) => o.value === value) ?? null} onChange={(o) => o && void change(o.value)} menuPlacement="auto" />
    </div>
  )
}

/** One editable shortcut: click the keys, press the new combination (Esc cancels). */
function ShortcutKeys({ binding, onChange }: { binding: EffectiveBinding; onChange: (keys: string) => void }) {
  const { t } = useTranslation()
  const [recording, setRecording] = useState(false)

  useEffect(() => {
    if (!recording) return
    // Window capture: runs before the global shortcuts and the dialog's own Escape handling.
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') return setRecording(false)
      const combo = comboFromEvent(e)
      if (isModifierOnly(combo)) return // wait for the actual key
      setRecording(false)
      onChange(combo)
    }
    const stop = () => setRecording(false)
    window.addEventListener('keydown', onKey, { capture: true })
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true })
      window.removeEventListener('blur', stop)
    }
  }, [recording, onChange])

  return (
    <button
      type="button"
      className={recording ? 'shortcut-keys recording' : binding.disabled ? 'shortcut-keys disabled' : 'shortcut-keys'}
      title={t('settings.shortcuts.change')}
      onClick={() => setRecording(true)}
    >
      {recording ? t('settings.shortcuts.press') : binding.disabled ? t('settings.shortcuts.none') : <kbd>{binding.keys}</kbd>}
    </button>
  )
}

function Shortcuts({ query }: { query: string }) {
  const { t, i18n } = useTranslation()
  const [overrides, setOverrides] = useSetting('keyOverrides')
  const keymap = useMemo(() => effectiveKeymap(overrides), [overrides])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const labels = useMemo(() => commandLabels(), [i18n.language])
  const [conflict, setConflict] = useState<{ id: string; keys: string; with: string[] } | null>(null)
  const label = (b: EffectiveBinding) => labels.get(b.command) ?? b.command
  const scope = (b: EffectiveBinding) =>
    `${b.workspace ? t(`workspaces.${b.workspace}`) : t('settings.shortcuts.everywhere')}${b.when ? ` · ${t(`settings.shortcuts.${b.when}`)}` : ''}`

  const write = (id: string, keys: string | null, defaultKeys: string) => {
    const next = { ...overrides }
    if (keys === null || keys === defaultKeys) delete next[id]
    else next[id] = keys
    setOverrides(next)
  }
  const change = (b: EffectiveBinding, keys: string) => {
    const others = keyConflicts(keymap, b, keys)
    write(b.id, keys, b.defaultKeys)
    setConflict(others.length ? { id: b.id, keys, with: others.map((o) => `${label(o)} (${scope(o)})`) } : null)
  }

  const q = query
  const rows = keymap.filter((b) => !q || `${b.keys} ${b.defaultKeys} ${b.command} ${label(b)} ${b.workspace ?? ''}`.toLowerCase().includes(q))
  const modified = Object.keys(overrides).length
  return (
    <div className="shortcuts-editor">
      <div className="shortcuts-toolbar">
        <span className="settings-value">{t('settings.shortcuts.help')}</span>
        {modified > 0 && (
          <Button size="sm" variant="outline" onClick={() => (setOverrides({}), setConflict(null))}>
            {t('settings.shortcuts.resetAll', { count: modified })}
          </Button>
        )}
      </div>
      {conflict && (
        <p className="shortcuts-conflict" role="alert">
          {t('settings.shortcuts.conflict', { keys: conflict.keys, with: conflict.with.join(', ') })}
        </p>
      )}
      <table className="settings-table">
        <thead>
          <tr>
            <th>{t('settings.shortcuts.command')}</th>
            <th>{t('settings.shortcuts.keys')}</th>
            <th>{t('settings.shortcuts.where')}</th>
            <th aria-label={t('settings.shortcuts.actions')} />
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const changed = b.id in overrides
            return (
              <tr key={b.id} className={changed ? 'shortcut-changed' : undefined}>
                <td>
                  <span title={b.command}>{label(b)}</span>
                </td>
                <td>
                  <ShortcutKeys binding={b} onChange={(keys) => change(b, keys)} />
                </td>
                <td>{scope(b)}</td>
                <td className="shortcut-actions">
                  {!b.disabled && (
                    <Button variant="ghost" size="sm" onClick={() => write(b.id, '', b.defaultKeys)}>
                      {t('settings.shortcuts.disable')}
                    </Button>
                  )}
                  {changed && (
                    <Button variant="ghost" size="sm" title={t('settings.shortcuts.default', { keys: b.defaultKeys })} onClick={() => write(b.id, null, b.defaultKeys)}>
                      <Icon icon={RotateCcw} size={12} />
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

/** Settings (gear in the activity bar, Ctrl+,): every app-wide option in one place. */
export function SettingsDialog() {
  const { t } = useTranslation()
  const open = useDialogStore((s) => s.settingsOpen)
  const initial = useDialogStore((s) => s.settingsSection)
  const setOpen = useDialogStore((s) => s.setSettingsOpen)
  const [active, setActive] = useState('general')
  const [query, setQuery] = useState('')
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [dataPath, setDataPath] = useState('')
  const agents = useAssistantStore((s) => s.agents)
  const llmInfo = useAssistantStore((s) => s.llm)
  const shapeModel = useOptionsStore((s) => (s.values['ai.aiShapeModel'] as string | undefined) ?? 'hunyuan3d')
  const paidOn = useSettingsStore((s) => s.values.cloudAiEnabled)
  // Paid cloud models cannot be chosen while they are turned off.
  // Shape model choices: local engines and the optional cloud services (API keys in AI › Manage models).
  const shapeChoices = AI_PROVIDERS.map((p) => ({ value: p.id, label: `${p.name} (${p.kind === 'local' ? t('aiModels.filters.local') : 'API'})` })).map((o) => (isPaidModel(o.value) && !paidOn ? { ...o, label: `${o.label} · ${t('options.paidOff')}`, isDisabled: true } : o))

  useEffect(() => {
    if (!open) return
    const api = window.formax
    void api?.app.getInfo().then(setInfo)
    void api?.app.getPaths().then((p) => setDataPath(p.userData))
  }, [open])

  // Tab open in each tabbed section (AI and agents: models | assistant).
  const [sectionTab, setSectionTab] = useState<Record<string, string>>({})

  const changeOpen = (next: boolean) => {
    if (next) {
      setActive(initial ?? 'general')
      setQuery('')
    }
    setOpen(next)
  }

  const clearRecent = async () => {
    const ok = await useDialogStore.getState().askConfirm({ title: t('settings.data.clearRecent'), description: t('settings.data.clearRecentConfirm'), confirmLabel: t('settings.data.clear'), danger: true })
    if (ok) {
      await window.formax?.recent.clear()
      toast.success(t('settings.data.recentCleared'))
    }
  }

  const reset = async () => {
    const ok = await useDialogStore.getState().askConfirm({ title: t('settings.reset'), description: t('settings.resetConfirm'), confirmLabel: t('settings.resetAction'), danger: true })
    if (ok) resetSettings()
  }

  const withTab = (tab: string, row: Row): Row => ({ ...row, tab })
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
  const r = (id: string, control?: ReactNode, withDesc = true): Row => ({
    id,
    label: t(`settings.rows.${id}`),
    description: withDesc ? t(`settings.rows.${id}Desc`) : undefined,
    control,
  })

  const sections: Section[] = [
    {
      id: 'general',
      icon: SlidersHorizontal,
      group: 0,
      rows: [
        r('language', <SelectSetting k="language" options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />),
        r('startWorkspace', <SelectSetting k="startWorkspace" options={[{ value: 'last', label: t('settings.lastWorkspace') }, ...WORKSPACE_IDS.map((w) => ({ value: w, label: t(`workspaces.${w}`) }))]} />),
        r('systemNotifications', <SwitchSetting k="systemNotifications" />),
        r('checkUpdatesOnStart', <SwitchSetting k="checkUpdatesOnStart" />),
        r('showOnboarding', <SwitchSetting k="showOnboarding" />),
      ],
    },
    {
      id: 'appearance',
      icon: Palette,
      group: 0,
      rows: [
        r('theme', <SelectSetting k="theme" options={(['dark', 'light', 'system'] as const).map((v) => ({ value: v, label: t(`settings.themes.${v}`) }))} />),
        r('uiScale', <SelectSetting k="uiScale" options={(['90', '100', '110', '125'] as const).map((v) => ({ value: v, label: `${v} %` }))} />),
        r(
          'accent',
          <AccentPicker />,
        ),
        r('reduceMotion', <SwitchSetting k="reduceMotion" />),
      ],
    },
    {
      id: 'viewport',
      icon: Box,
      group: 0,
      rows: [
        r('viewportShading', <SelectSetting k="viewportShading" options={SHADING_CHOICES.map((m) => ({ value: m, label: t(`viewport.shading.${m}`) }))} />),
        r('viewportGrid', <SwitchSetting k="viewportGrid" />),
        r('viewportOrthographic', <SwitchSetting k="viewportOrthographic" />),
        r('textureOnMeshChange', <SelectSetting k="textureOnMeshChange" options={(['ask', 'transfer'] as const).map((v) => ({ value: v, label: t(`settings.textureOnMeshChange.${v}`) }))} />),
      ],
    },
    {
      id: 'sculpt',
      icon: Hammer,
      group: 1,
      rows: [
        r('sculptUndoMb', <NumberSetting k="sculptUndoMb" min={32} max={4096} step={32} unit="MB" />),
        r('sculptHeavyMillions', <NumberSetting k="sculptHeavyMillions" min={0.5} max={50} step={0.5} unit="M" />),
      ],
    },
    {
      id: 'ai',
      icon: Sparkles,
      group: 1,
      // What makes 3D and images (models) apart from what talks to you (assistant, CLI agents).
      tabs: ['models', 'assistant'],
      rows: [
        withTab('models', r(
          'shapeModel',
          <div className="settings-select">
            <AppSelect
              isSearchable={false}
              options={shapeChoices}
              value={shapeChoices.find((o) => o.value === shapeModel) ?? null}
              onChange={(o) => o && useOptionsStore.getState().setValue('ai.aiShapeModel', o.value)}
              menuPlacement="auto"
            />
          </div>,
        )),
        {
          tab: 'assistant',
          ...r('localLlm', <LocalLlmControl />),
          description: llmInfo ? `${llmInfo.model.name} (${llmInfo.model.upstream}) · ${(llmInfo.model.sizeBytes / 1e9).toFixed(1)} GB · ${llmInfo.model.license} · ${llmInfo.backend.toUpperCase()}${llmInfo.error ? ` · ${llmInfo.error.startsWith('MODEL_NOT_PUBLISHED') ? t('aiModels.errors.notPublished') : llmInfo.error.startsWith('CDN_UNREACHABLE') ? t('aiModels.errors.cdnUnreachable') : llmInfo.error}` : ''}` : t('settings.rows.localLlmDesc'),
        },
        withTab('assistant', r('localLlmModel', <LocalLlmModelSelect />)),
        withTab('assistant', r('localLlmAuto', <SwitchSetting k="localLlmAuto" />)),
        withTab('models', r('cloudAiEnabled', <Switch checked={paidOn} onCheckedChange={(v: boolean) => setCloudAiEnabled(v)} />)),
        withTab('models', r(
          'models',
          <Button size="sm" variant="outline" onClick={() => useDialogStore.getState().setModelsOpen(true)}>
            {t('settings.ai.manage')}
          </Button>,
        )),
        {
          tab: 'assistant',
          ...r(
            'agents',
            <Button size="sm" variant="outline" onClick={() => void refreshAgents()}>
              {t('settings.ai.detect')}
            </Button>,
          ),
          description: agents.length
            ? agents.map((a) => `${a.name}: ${!a.supported ? t('assistant.engines.pending') : a.available ? (a.version ?? t('settings.ai.found')) : t('assistant.engines.notInstalled')}`).join(' · ')
            : t('settings.rows.agentsDesc'),
        },
        { ...r('claudeAgent', <AgentModelPicker agent="claude" />), description: t('settings.rows.agentModelDesc', { name: 'Claude Code' }), tab: 'assistant' },
        { ...r('copilotAgent', <AgentModelPicker agent="copilot" />), description: t('settings.rows.agentModelDesc', { name: 'Copilot CLI' }), tab: 'assistant' },
      ],
    },
    {
      // Art director (B6.9): the agent that reviews and corrects generated models.
      id: 'artDirector',
      icon: Clapperboard,
      group: 1,
      rows: [
        r('reviewAgent', <SelectSetting k="reviewAgent" options={[{ value: 'claude', label: 'Claude Code' }, { value: 'copilot', label: 'GitHub Copilot CLI' }, { value: 'codex', label: 'Codex CLI' }]} />),
        r('reviewFocus', <SelectSetting k="reviewFocus" options={(['all', 'shape', 'texture'] as const).map((v) => ({ value: v, label: t(`options.choices.review${v[0]!.toUpperCase()}${v.slice(1)}`) }))} />),
        r('reviewAttempts', <NumberSetting k="reviewAttempts" min={0} max={3} step={1} />),
        r(
          'reviewActions',
          <div className="settings-inline">
            {/* They act on the selection: the dialog closes so the result is visible. */}
            <Button size="sm" variant="outline" onClick={() => { setOpen(false); executeCommand('ai.review') }}>
              {t('settings.artDirector.review')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => { setOpen(false); executeCommand('ai.improvePrompt') }}>
              {t('settings.artDirector.improve')}
            </Button>
          </div>,
        ),
      ],
    },
    {
      id: 'performance',
      icon: Gauge,
      group: 1,
      rows: [
        { id: 'systemMonitor', label: t('monitor.title'), block: <SystemMonitor /> },
        { ...r('workers', <NumberSetting k="workers" min={0} max={16} step={1} />), description: t('settings.rows.workersDesc', { cores }) },
      ],
    },
    {
      id: 'plugins',
      icon: Puzzle,
      group: 1,
      rows: [
        r('pluginsEnabled', <SwitchSetting k="pluginsEnabled" />),
        r('pluginsFolder', <PluginsFolderControl />),
        { id: 'pluginsList', label: t('settings.sections.plugins'), block: <PluginsList /> },
        { id: 'pluginsCatalog', label: t('plugins.catalog.title'), block: <PluginsCatalog /> },
      ],
    },
    {
      id: 'shortcuts',
      icon: Keyboard,
      group: 2,
      rows: [{ id: 'shortcutsTable', label: t('settings.sections.shortcuts'), block: <Shortcuts query={query.trim().toLowerCase()} /> }],
    },
    {
      id: 'data',
      icon: Database,
      group: 2,
      rows: [
        { ...r('dataFolder', <code className="settings-path">{dataPath || '—'}</code>), description: t('settings.rows.dataFolderDesc') },
        r(
          'recent',
          <Button size="sm" variant="outline" onClick={() => void clearRecent()}>
            {t('settings.data.clear')}
          </Button>,
        ),
        r('logKeepSessions', <NumberSetting k="logKeepSessions" min={1} max={50} step={1} />),
        r('logMaxSessionMb', <NumberSetting k="logMaxSessionMb" min={1} max={100} step={1} unit="MB" />),
        r(
          'layout',
          <Button size="sm" variant="outline" onClick={() => executeCommand('layout.reset')}>
            {t('settings.data.reset')}
          </Button>,
        ),
      ],
    },
    {
      id: 'about',
      icon: Info,
      group: 2,
      rows: [
        { id: 'version', label: t('settings.rows.version'), control: <span className="settings-value">{info ? `${info.name} ${info.version}` : '—'}</span> },
        {
          id: 'runtime',
          label: t('settings.rows.runtime'),
          control: <span className="settings-value mono">{info ? `Electron ${info.versions.electron} · Chromium ${info.versions.chrome} · Node ${info.versions.node}` : '—'}</span>,
        },
        { id: 'hardware', label: t('settings.rows.hardware'), block: <HardwareSummary refreshKey={open} /> },
      ],
    },
  ]

  const q = query.trim().toLowerCase()
  const visible = q
    ? sections
        .map((s) => ({
          ...s,
          rows: s.rows.filter((row) => row.block || `${row.label} ${row.description ?? ''} ${t(`settings.sections.${s.id}`)}`.toLowerCase().includes(q)),
        }))
        .filter((s) => s.rows.some((row) => !row.block) || (s.id === 'shortcuts' && getKeymapWithDisabled().some((b) => `${b.keys} ${b.command}`.toLowerCase().includes(q))))
    : sections.filter((s) => s.id === active)

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="settings-dialog">
        <DialogTitle className="settings-title">{t('settings.title')}</DialogTitle>
        <div className="settings-layout">
          <nav className="settings-nav" aria-label={t('settings.title')}>
            <div className="settings-search">
              <Icon icon={Search} size={14} />
              <Input value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder={t('settings.search')} aria-label={t('settings.search')} />
            </div>
            <div className="settings-nav-list">
              {sections.map((s, i) => (
                <Fragment key={s.id}>
                  {i > 0 && sections[i - 1]!.group !== s.group && <hr />}
                  <button
                    type="button"
                    className={!q && active === s.id ? 'settings-nav-item active' : 'settings-nav-item'}
                    onClick={() => {
                      setQuery('')
                      setActive(s.id)
                    }}
                  >
                    <Icon icon={s.icon} size={16} />
                    <span>{t(`settings.sections.${s.id}`)}</span>
                  </button>
                </Fragment>
              ))}
            </div>
            <button type="button" className="settings-nav-footer" onClick={() => void reset()}>
              <span>{t('settings.reset')}</span>
              <Icon icon={RotateCcw} size={13} />
            </button>
          </nav>
          <ScrollArea className="settings-content">
            {visible.length === 0 && <p className="settings-empty">{t('settings.noResults', { query })}</p>}
            {visible.map((s) => (
              <section key={s.id} className="settings-section">
                <h3>{t(`settings.sections.${s.id}`)}</h3>
                {/* Tabs only when browsing: a search shows every match of the section. */}
                {s.tabs && !q && (
                  <Tabs value={sectionTab[s.id] ?? s.tabs[0]!} onValueChange={(v) => setSectionTab((prev) => ({ ...prev, [s.id]: v }))}>
                    <TabsList size="sm" className="settings-tabs">
                      {s.tabs.map((tab) => (
                        <TabsTrigger key={tab} value={tab} size="sm">
                          {t(`settings.tabs.${tab}`)}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                )}
                {s.rows.filter((row) => !s.tabs || q || !row.tab || row.tab === (sectionTab[s.id] ?? s.tabs[0])).map((row) =>
                  row.block ? (
                    <div key={row.id} className="settings-block">
                      {row.block}
                    </div>
                  ) : (
                    <div key={row.id} className="settings-row">
                      <div className="settings-row-text">
                        <span className="settings-row-label">{row.label}</span>
                        {row.description && <span className="settings-row-desc">{row.description}</span>}
                      </div>
                      <div className="settings-row-control">{row.control}</div>
                    </div>
                  ),
                )}
              </section>
            ))}
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function AccentPicker() {
  const { t } = useTranslation()
  const [value, set] = useSetting('accent')
  return (
    <div className="settings-swatches" role="radiogroup" aria-label={t('settings.rows.accent')}>
      {(Object.keys(ACCENTS) as (keyof typeof ACCENTS)[]).map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          aria-label={t(`settings.accents.${k}`)}
          title={t(`settings.accents.${k}`)}
          className={value === k ? 'settings-swatch active' : 'settings-swatch'}
          style={{ background: ACCENTS[k] }}
          onClick={() => set(k)}
        />
      ))}
    </div>
  )
}

