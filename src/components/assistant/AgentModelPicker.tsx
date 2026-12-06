'use client'

import { useTranslation } from 'react-i18next'
import { AppSelect } from '@/components/ui/AppSelect'
import type { Settings } from '@/lib/settings/schema'
import { useSettingsStore } from '@/stores/settings-store'
import { AGENT_DEFAULTS, AGENT_EFFORTS, AGENT_MODEL_SUGGESTIONS, type AgentId } from '@shared/types/agent'

type Configurable = Extract<AgentId, 'claude' | 'copilot'>

const KEYS = {
  claude: { model: 'claudeModel', effort: 'claudeEffort' },
  copilot: { model: 'copilotModel', effort: 'copilotEffort' },
} as const

/**
 * Model and reasoning effort of an agent CLI, as two selects. Saved in settings and used by the
 * next run (defaults in AGENT_DEFAULTS). Shared by Settings › AI and the assistant panel.
 */
export function AgentModelPicker({ agent, compact = false }: { agent: Configurable; compact?: boolean }) {
  const { t } = useTranslation()
  const keys = KEYS[agent]
  // Settings loaded before the defaults existed may still hold '' until the next start.
  const model = useSettingsStore((s) => s.values[keys.model]) || AGENT_DEFAULTS[agent].model
  const effort = useSettingsStore((s) => s.values[keys.effort]) || AGENT_DEFAULTS[agent].effort
  const set = useSettingsStore((s) => s.set)

  // A model saved by hand (older versions had a text field) stays selectable.
  const names = AGENT_MODEL_SUGGESTIONS[agent].includes(model) ? AGENT_MODEL_SUGGESTIONS[agent] : [model, ...AGENT_MODEL_SUGGESTIONS[agent]]
  const models = names.map((m) => ({ value: m, label: m }))
  const efforts = AGENT_EFFORTS.map((e) => ({ value: e, label: t(`assistant.effort.${e}`) }))

  return (
    <div className={compact ? 'agent-model-picker compact' : 'agent-model-picker'}>
      <div className="agent-model-select">
        <AppSelect
          aria-label={t('assistant.model')}
          isSearchable={false}
          options={models}
          value={models.find((o) => o.value === model) ?? null}
          onChange={(o) => o && set(keys.model, o.value)}
          menuPlacement="auto"
        />
      </div>
      <div className="agent-effort-select">
        <AppSelect
          aria-label={t('assistant.effortLabel')}
          isSearchable={false}
          options={efforts}
          value={efforts.find((o) => o.value === effort) ?? null}
          onChange={(o) => o && set(keys.effort, o.value as Settings['claudeEffort'])}
          menuPlacement="auto"
        />
      </div>
    </div>
  )
}
