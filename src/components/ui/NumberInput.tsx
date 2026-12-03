'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { Icon, Input } from '@kivora/nextjs'

interface NumberInputProps {
  value: number
  /** Called live while dragging / stepping, and on text commit. */
  onCommit: (value: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  /** Short leading label, e.g. the axis letter in vector fields. */
  prefix?: string
  ariaLabel: string
  className?: string
}

/** Pixels of horizontal drag per step. */
const PX_PER_STEP = 4
/** Movement before a press becomes a drag instead of a click. */
const DRAG_THRESHOLD = 3

const clamp = (n: number, min?: number, max?: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n))
const decimalsOf = (n: number) => (String(n).split('.')[1] ?? '').length
const roundTo = (n: number, decimals: number) => Number(n.toFixed(Math.min(6, decimals)))

/**
 * Blender-style numeric field:
 * ‹ › buttons step the value · click + drag scrubs it (Shift = fine, Ctrl = whole steps) ·
 * click without dragging edits as text · ↑/↓ step when focused · typing a digit starts editing.
 */
export function NumberInput({ value, onCommit, min, max, step = 1, unit, prefix, ariaLabel, className }: NumberInputProps) {
  const [editing, setEditing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const press = useRef<{ x: number; start: number; moved: boolean } | null>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  const decimals = Math.max(decimalsOf(step), decimalsOf(value) > 3 ? 3 : decimalsOf(value))

  const set = (n: number) => {
    const next = roundTo(clamp(n, min, max), decimals + 1)
    if (next !== value) onCommit(next)
  }
  const stepBy = (dir: 1 | -1, e?: { shiftKey: boolean }) => set(value + dir * step * (e?.shiftKey ? 10 : 1))

  const fixed = value.toFixed(decimals)
  const display = `${decimals > 0 ? fixed.replace(/\.?0+$/, '') : fixed}${unit ? ` ${unit}` : ''}`

  if (editing) {
    return (
      <div className={`number-field editing ${className ?? ''}`}>
        <Input
          size="sm"
          autoFocus
          inputMode="decimal"
          aria-label={ariaLabel}
          defaultValue={String(value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            const n = Number.parseFloat(e.currentTarget.value.replace(',', '.'))
            if (Number.isFinite(n)) set(n)
            setEditing(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.currentTarget.value = String(value)
              e.currentTarget.blur()
            }
            if (e.key === 'Tab') e.currentTarget.blur()
          }}
        />
      </div>
    )
  }

  return (
    <div
      ref={fieldRef}
      role="spinbutton"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      className={['number-field', dragging && 'dragging', className].filter(Boolean).join(' ')}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault()
          stepBy(1, e)
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault()
          stepBy(-1, e)
        } else if (e.key === 'Enter' || /^[0-9.,-]$/.test(e.key)) {
          setEditing(true)
        }
      }}
    >
      <button
        type="button"
        tabIndex={-1}
        className="number-field-step left"
        aria-label="-"
        onClick={(e) => stepBy(-1, e)}
      >
        <Icon icon={ChevronLeft} size={12} />
      </button>

      <span
        className="number-field-value"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          press.current = { x: e.clientX, start: value, moved: false }
        }}
        onPointerMove={(e) => {
          const p = press.current
          if (!p) return
          const dx = e.clientX - p.x
          if (!p.moved && Math.abs(dx) < DRAG_THRESHOLD) return
          if (!p.moved) {
            p.moved = true
            setDragging(true)
          }
          const factor = e.shiftKey ? 0.1 : 1
          let next = p.start + (dx / PX_PER_STEP) * step * factor
          if (e.ctrlKey) next = Math.round(next / step) * step
          set(next)
        }}
        onPointerUp={(e) => {
          const p = press.current
          press.current = null
          if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
          setDragging(false)
          if (p && !p.moved) setEditing(true)
          else fieldRef.current?.focus()
        }}
        onPointerCancel={() => {
          press.current = null
          setDragging(false)
        }}
      >
        {prefix && <span className="number-field-prefix">{prefix}</span>}
        {display}
      </span>

      <button
        type="button"
        tabIndex={-1}
        className="number-field-step right"
        aria-label="+"
        onClick={(e) => stepBy(1, e)}
      >
        <Icon icon={ChevronRight} size={12} />
      </button>
    </div>
  )
}
