'use client'

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@/components/ui/AppSelect'
import { VALID_MODEL } from '@/lib/agent/agent-session'
import type { Settings } from '@/lib/settings/schema'
import { useSettingsStore } from '@/stores/settings-store'
import { AGENT_EFFORTS, AGENT_MODEL_SUGGESTIONS, type AgentId } from '@shared/types/agent'

type Configurable = Extract<AgentId, 'claude' | 'copilot'>

const KEYS = {
  claude: { model: 'claudeModel', effort: 'claudeEffort' },
  copilot: { model: 'copilotModel', effort: 'copilotEffort' },
} as const

/**
 * Model (free text with suggestions) and reasoning effort of an agent CLI. Saved in settings and
 * used by the next run; empty = the CLI's own default. Shared by Settings › AI and the assistant.
 */
export function AgentModelPicker({ agent, compact = false }: { agent: Configurable; compact?: boolean }) {
  const { t } = useTranslation()
  const keys = KEYS[agent]
  const model = useSettingsStore((s) => s.values[keys.model])
  const effort = useSettingsStore((s) => s.values[keys.effort])
  const set = useSettingsStore((s) => s.set)
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? model
  const invalid = value.trim() !== '' && !VALID_MODEL.test(value.trim())
  const listId = `agent-models-${agent}`

  const commit = () => {
    if (draft === null) return
    const v = draft.trim()
    if (v === '' || VALID_MODEL.test(v)) set(keys.model, v)
    setDraft(null)
  }

  const efforts = [{ value: '', label: t('assistant.effort.default') }, ...AGENT_EFFORTS.map((e) => ({ value: e, label: t(`assistant.effort.${e}`) }))]

  return (
    <div className={compact ? 'agent-model-picker compact' : 'agent-model-picker'}>
      <input
        className={invalid ? 'agent-model-input invalid' : 'agent-model-input'}
        list={listId}
        value={value}
        placeholder={t('assistant.modelDefault')}
        aria-label={t('assistant.model')}
        aria-invalid={invalid}
        title={invalid ? t('assistant.modelInvalid') : t('assistant.modelHint')}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setDraft(null)
        }}
      />
      <datalist id={listId}>
        {AGENT_MODEL_SUGGESTIONS[agent].map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <div className="agent-effort-select">
        <AppSelect
          aria-label={t('assistant.effortLabel')}
          isSearchable={false}
          options={efforts}
          value={efforts.find((o) => o.value === effort) ?? efforts[0]!}
          onChange={(o) => o && set(keys.effort, o.value as Settings['claudeEffort'])}
          menuPlacement="auto"
        />
      </div>
    </div>
  )
}
