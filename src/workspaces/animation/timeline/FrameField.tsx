'use client'

import { Input } from '@kivora/nextjs'

interface FrameFieldProps {
  label?: string
  value: number
  onCommit: (value: number) => void
  ariaLabel: string
  wide?: boolean
}

/** Numeric frame input that commits on Enter / blur. Re-mounts (key) when the external value changes. */
export function FrameField({ label, value, onCommit, ariaLabel, wide }: FrameFieldProps) {
  const commit = (raw: string) => {
    const n = Number.parseInt(raw, 10)
    if (Number.isFinite(n) && n !== value) onCommit(n)
  }

  return (
    <label className={wide ? 'frame-field wide' : 'frame-field'}>
      {label && <span>{label}</span>}
      <Input
        key={value}
        size="sm"
        inputMode="numeric"
        aria-label={ariaLabel}
        defaultValue={String(value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(e.currentTarget.value)
            e.currentTarget.blur()
          }
          if (e.key === 'Escape') e.currentTarget.blur()
        }}
      />
    </label>
  )
}
