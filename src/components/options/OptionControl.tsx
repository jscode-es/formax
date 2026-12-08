'use client'

import { CircleAlert, CircleHelp, Layers } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Input, Slider, Switch, Tooltip, TooltipContent, TooltipTrigger } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
import { useCloudKeys } from '@/hooks/use-cloud-keys'
import { isRemoteProvider } from '@shared/ai/remote-providers'
import { AiTaskButton } from '@/components/ai/AiTaskButton'
import { NumberInput } from '@/components/ui/NumberInput'
import { ModifiersField } from './ModifiersField'
import { BoneField } from './BoneField'
import { WeightPaintField } from './WeightPaintField'
import { EnvironmentField } from './EnvironmentField'
import { CompareField } from './CompareField'
import { Layers2DField } from './Layers2DField'
import { LightCameraField } from './LightCameraField'
import { MaterialField } from './MaterialField'
import { MeshReportField } from './MeshReportField'
import { PaintLayersField } from './PaintLayersField'
import { BrushesField } from './BrushesField'
import { PaintTextureField } from './PaintTextureField'
import { PointCloudField } from './PointCloudField'
import { TransformField } from './TransformField'
import { executeCommand } from '@/lib/commands/app-commands'
import { useOptionsStore } from '@/stores/options-store'
import { useSettingsStore } from '@/stores/settings-store'
import type { OptionField, OptionValue, SelectChoice } from '@/workspaces/options-types'

function Help({ helpKey }: { helpKey?: string }) {
  const { t } = useTranslation()
  if (!helpKey) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="option-help" tabIndex={0}>
          <Icon icon={CircleHelp} size={12} label={t('options.helpLabel')} />
        </span>
      </TooltipTrigger>
      <TooltipContent size="sm" side="left" className="option-help-content">
        {t(helpKey)}
      </TooltipContent>
    </Tooltip>
  )
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(n < 1 && n > -1 ? 3 : 2).replace(/0+$/, ''))

/** Renders one declarative option field bound to the options store. */
export function OptionControl({ field, storeKey }: { field: OptionField; storeKey: string }) {
  const { t } = useTranslation()
  const stored = useOptionsStore((s) => s.values[storeKey])
  const setValue = useOptionsStore((s) => s.setValue)
  // Paid cloud models can be turned off (Settings › AI, AI › Manage models).
  const paidOff = useSettingsStore((s) => !s.values.cloudAiEnabled)
  const label = t(`options.fields.${field.id}`)
  const set = (v: OptionValue) => setValue(storeKey, v)

  const labelEl = (
    <span className="option-label">
      {label}
      <Help helpKey={field.helpKey} />
    </span>
  )

  switch (field.type) {
    case 'button':
      if (field.aiTask)
        return (
          <AiTaskButton
            task={field.aiTask}
            size="sm"
            variant={field.variant === 'outline' ? 'outline' : 'default'}
            className="option-button"
            onClick={() => executeCommand(field.command)}
          >
            {label}
          </AiTaskButton>
        )
      return (
        <Button
          size="sm"
          variant={field.variant === 'outline' ? 'outline' : 'default'}
          className="option-button"
          onClick={() => executeCommand(field.command)}
        >
          {label}
        </Button>
      )

    case 'custom':
      return field.component === 'modifiers' ? (
        <ModifiersField />
      ) : field.component === 'pointCloud' ? (
        <PointCloudField />
      ) : field.component === 'meshReport' ? (
        <MeshReportField />
      ) : field.component === 'material' ? (
        <MaterialField />
      ) : field.component === 'paintLayers' ? (
        <PaintLayersField />
      ) : field.component === 'brushes' ? (
        <BrushesField />
      ) : field.component === 'paintTexture' ? (
        <PaintTextureField />
      ) : field.component === 'lightCamera' ? (
        <LightCameraField />
      ) : field.component === 'layers2d' ? (
        <Layers2DField />
      ) : field.component === 'bone' ? (
        <BoneField />
      ) : field.component === 'weightPaint' ? (
        <WeightPaintField />
      ) : field.component === 'environment' ? (
        <EnvironmentField />
      ) : field.component === 'compare' ? (
        <CompareField />
      ) : null

    case 'note':
      return <p className="option-note">{t(`options.notes.${field.id}`)}</p>

    case 'switch': {
      const value = (stored as boolean | undefined) ?? field.default
      return (
        <label className="option-row">
          {labelEl}
          <Switch checked={value} onCheckedChange={set} aria-label={label} />
        </label>
      )
    }

    case 'number': {
      const value = (stored as number | undefined) ?? field.default
      return (
        <div className="option-row">
          {labelEl}
          <NumberInput
            className="option-number"
            value={value}
            min={field.min}
            max={field.max}
            step={field.step}
            unit={field.unit}
            ariaLabel={label}
            onCommit={set}
          />
        </div>
      )
    }

    case 'slider': {
      const value = (stored as number | undefined) ?? field.default
      return (
        <div className="option-stack">
          <div className="option-row compact">
            {labelEl}
            <span className="option-value">
              {fmt(value)}
              {field.unit ? ` ${field.unit}` : ''}
            </span>
          </div>
          <Slider
            value={[value]}
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            aria-label={label}
            onValueChange={(v) => set(v[0] ?? field.default)}
          />
        </div>
      )
    }

    case 'select':
      return (
        <div className="option-stack">
          {labelEl}
          <ChoiceSelect choices={field.choices} value={(stored as string | undefined) ?? field.default} label={label} paidOff={paidOff} onChange={set} />
        </div>
      )

    case 'text': {
      const value = (stored as string | undefined) ?? field.default
      return (
        <div className="option-stack">
          {labelEl}
          <Input
            key={value}
            size="sm"
            defaultValue={value}
            placeholder={field.placeholder ? t(field.placeholder) : undefined}
            aria-label={label}
            spellCheck={false}
            onBlur={(e) => e.currentTarget.value.trim() !== value && set(e.currentTarget.value.trim())}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </div>
      )
    }

    case 'color': {
      const value = (stored as string | undefined) ?? field.default
      return (
        <label className="option-row">
          {labelEl}
          <span className="option-color">
            <span className="option-color-hex">{value.toUpperCase()}</span>
            <input type="color" value={value} aria-label={label} onChange={(e) => set(e.currentTarget.value)} />
          </span>
        </label>
      )
    }

    case 'vector3': {
      if (field.bind) return <TransformField bind={field.bind} label={label} unit={field.unit} step={field.step} />
      const value = (stored as [number, number, number] | undefined) ?? field.default
      return (
        <div className="option-stack">
          <span className="option-label">
            {label}
            {field.unit && <span className="option-unit">({field.unit})</span>}
            <Help helpKey={field.helpKey} />
          </span>
          <div className="option-vector">
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <NumberInput
                key={axis}
                prefix={axis}
                className={`axis-${axis.toLowerCase()}`}
                value={value[i]!}
                step={field.step}
                ariaLabel={`${label} ${axis}`}
                onCommit={(n) => {
                  const next: [number, number, number] = [...value]
                  next[i] = n
                  set(next)
                }}
              />
            ))}
          </div>
        </div>
      )
    }
  }
}

interface ChoiceOption {
  value: string
  label: string
  isDisabled: boolean
  /** Paid service without an API key yet. */
  noKey: boolean
  multiview: boolean
}

/**
 * Select of a declarative field. Paid cloud services are greyed out while paid models are off
 * (Settings › AI) and marked with a warning while their API key is missing; models that accept
 * several views carry a "multiview" badge.
 */
function ChoiceSelect({ choices, value, label, paidOff, onChange }: { choices: SelectChoice[]; value: string; label: string; paidOff: boolean; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  const hasPaid = choices.some((c) => c.paid)
  const keys = useCloudKeys(hasPaid)
  const options: ChoiceOption[] = choices.map((c) => {
    const off = Boolean(c.paid && paidOff)
    return {
      value: c.value,
      label: `${c.label ?? t(c.labelKey ?? c.value)}${c.disabled ? ` · ${t('options.pending')}` : off ? ` · ${t('options.paidOff')}` : ''}`,
      isDisabled: Boolean(c.disabled) || off,
      noKey: Boolean(c.paid && !off && keys.status && isRemoteProvider(c.value) && !keys.configured(c.value)),
      multiview: Boolean(c.multiview),
    }
  })
  return (
    <AppSelect<ChoiceOption>
      aria-label={label}
      isSearchable={false}
      options={options}
      value={options.find((o) => o.value === value) ?? null}
      onChange={(o) => {
        if (o) onChange(o.value)
      }}
      // A key saved in AI › Manage models shows up the next time the list opens.
      onMenuOpen={hasPaid ? keys.refresh : undefined}
      formatOptionLabel={(o) => (
        <span className="choice-label">
          <span className="choice-name">{o.label}</span>
          {o.multiview && (
            <span className="choice-badge" title={t('options.multiviewHint')}>
              <Layers size={11} /> {t('options.multiview')}
            </span>
          )}
          {o.noKey && (
            <span className="choice-warn" title={t('options.noApiKey')} aria-label={t('options.noApiKey')}>
              <CircleAlert size={14} />
            </span>
          )}
        </span>
      )}
      menuPlacement="auto"
    />
  )
}
