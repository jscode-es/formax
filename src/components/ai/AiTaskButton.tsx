'use client'

import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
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

/** m:ss since `since`, refreshed every second while `since` is set. */
export function useElapsed(since: number | null): string | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === null) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])
  if (since === null) return null
  const s = Math.max(0, Math.floor((now - since) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Button of an AI task. While any AI task runs it is disabled (one GPU task at a time, see
 * lib/ai/busy.ts); the button of the running task becomes its progress bar: the real stage, the
 * percentage when the model reports one (an indeterminate sweep otherwise) and the elapsed time,
 * so a long step still shows it is alive.
 */
export function AiTaskButton({ task, onClick, className, size, variant, children }: AiTaskButtonProps) {
  const { t } = useTranslation()
  const busy = useAiStore((s) => s.busy)
  const stage = useAiStore((s) => s.generation?.stage ?? null)
  const progress = useAiStore((s) => s.generation?.progress ?? null)
  const startedAt = useAiStore((s) => s.generation?.startedAt ?? null)
  const batchIndex = useAiStore((s) => s.batch?.index ?? 0)
  const batchTotal = useAiStore((s) => s.batch?.total ?? 0)
  const running = busy === task
  const elapsed = useElapsed(running ? startedAt : null)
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
            {batchTotal > 1 && <span className="ai-task-count">{t('ai.batchCount', { index: batchIndex, total: batchTotal })} · </span>}
            {stage ? t(`ai.stages.${stage}`) : t('ai.processing')}
            {pct != null && <span className="ai-task-pct"> {pct}%</span>}
            {elapsed && <span className="ai-task-time"> · {elapsed}</span>}
          </span>
        </>
      ) : (
        children
      )}
    </Button>
  )
}
