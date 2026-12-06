'use client'

import { CircleHelp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Input, Slider, Switch, Tooltip, TooltipContent, TooltipTrigger } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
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

    case 'select': {
      const value = (stored as string | undefined) ?? field.default
      const options = field.choices.map((c: SelectChoice) => {
        const off = Boolean(c.paid && paidOff)
        return {
          value: c.value,
          label: `${c.label ?? t(c.labelKey ?? c.value)}${c.disabled ? ` · ${t('options.pending')}` : off ? ` · ${t('options.paidOff')}` : ''}`,
          isDisabled: c.disabled || off,
        }
      })
      return (
        <div className="option-stack">
          {labelEl}
          <AppSelect
            aria-label={label}
            isSearchable={false}
            options={options}
            value={options.find((o) => o.value === value) ?? null}
            onChange={(o) => {
              if (o) set(o.value)
            }}
            menuPlacement="auto"
          />
        </div>
      )
    }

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
