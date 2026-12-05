'use client'

import type { ComponentProps, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@kivora/nextjs'
import { useAiStore, type AiTask } from '@/stores/ai-store'

interface AiTaskButtonProps {
  task: AiTask
  onClick: () => void
  className?: string
  size?: ComponentProps<typeof Button>['size']
  variant?: ComponentProps<typeof Button>['variant']
  children: ReactNode
}

/**
 * Button of an AI task. While any AI task runs it is disabled (one GPU task at a time, see
 * lib/ai/busy.ts); the button of the running task becomes its progress bar: «Procesando…» with
 * the real stage and percentage when the model reports them, an indeterminate sweep otherwise.
 */
export function AiTaskButton({ task, onClick, className, size, variant, children }: AiTaskButtonProps) {
  const { t } = useTranslation()
  const busy = useAiStore((s) => s.busy)
  const stage = useAiStore((s) => s.generation?.stage ?? null)
  const progress = useAiStore((s) => s.generation?.progress ?? null)
  const batchIndex = useAiStore((s) => s.batch?.index ?? 0)
  const batchTotal = useAiStore((s) => s.batch?.total ?? 0)
  const running = busy === task
  const pct = progress != null ? Math.round(progress * 100) : null
  const classes = ['ai-task-button', running ? 'running' : '', className ?? ''].filter(Boolean).join(' ')

  return (
    <Button className={classes} size={size} variant={variant} disabled={busy !== null} aria-busy={running} onClick={onClick}>
      {running ? (
        <>
          <span
            className={pct != null ? 'ai-task-fill' : 'ai-task-fill indeterminate'}
            style={pct != null ? { width: `${pct}%` } : undefined}
            aria-hidden
          />
          <span className="ai-task-label" role="status" aria-live="polite">
            {t('ai.processing')}
            {batchTotal > 1 && <span className="ai-task-count"> {t('ai.batchCount', { index: batchIndex, total: batchTotal })}</span>}
            {stage && <span className="ai-task-stage"> · {t(`ai.stages.${stage}`)}</span>}
            {pct != null && <span className="ai-task-pct"> {pct}%</span>}
          </span>
        </>
      ) : (
        children
      )}
    </Button>
  )
}
