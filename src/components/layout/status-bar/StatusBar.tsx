'use client'

import { Bell, BellDot, Box, Cpu, Layers, Monitor, MousePointer2, Sparkles, Triangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Icon, Spinner } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { useAiStore } from '@/stores/ai-store'
import { useJobsStore } from '@/stores/jobs-store'
import { useNotificationStore } from '@/stores/notification-store'
import { useSceneStore } from '@/stores/scene-store'
import { StatusItem } from './StatusItem'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'

const fmt = new Intl.NumberFormat('es-ES')

/** Fixed VS Code–style status bar adapted to ForMax. */
export function StatusBar() {
  const { t } = useTranslation()
  const stats = useSceneStore((s) => s.stats)
  const jobs = useJobsStore((s) => s.jobs)
  const ai = useAiStore()
  const unread = useNotificationStore((s) => s.items.filter((n) => !n.read).length)

  const aiLabel = ai.mode === 'off' ? t('status.aiOff') : `${t(`status.ai.${ai.mode}`)}${ai.model ? ` · ${ai.model}` : ''}`

  return (
    <footer className="status-bar">
      <div className="status-group">
        <WorkspaceSwitcher />

        <StatusItem tooltip={t('status.sceneTooltip')} onClick={() => executeCommand('view.sceneStats')}>
          <Icon icon={Box} size={12} /> {fmt.format(stats.objects)}
          <Icon icon={MousePointer2} size={12} /> {fmt.format(stats.selected)}
          <Icon icon={Triangle} size={12} /> {fmt.format(stats.faces)}
          <Icon icon={Layers} size={12} /> {fmt.format(stats.vertices)}
        </StatusItem>

        <StatusItem tooltip={t('menu.jobQueue')} onClick={() => executeCommand('jobs.open')}>
          {jobs.length > 0 ? (
            <>
              <Spinner size="sm" variant="muted" />
              {t('status.jobsRunning', { count: jobs.length })}
            </>
          ) : (
            <>
              <Icon icon={Cpu} size={12} />
              {t('status.jobsIdle')}
            </>
          )}
        </StatusItem>
      </div>

      <div className="status-group">
        <StatusItem tooltip={t('menu.aiModels')} onClick={() => executeCommand('ai.models')} className={`ai-${ai.mode}`}>
          <Icon icon={Sparkles} size={12} />
          {aiLabel}
        </StatusItem>

        <StatusItem tooltip={t('status.rendererTooltip')} onClick={() => executeCommand('app.preferences')}>
          <Icon icon={Monitor} size={12} />
          WebGL 2
        </StatusItem>

        <StatusItem
          tooltip={unread > 0 ? t('status.notificationsUnread', { count: unread }) : t('status.notifications')}
          onClick={() => executeCommand('notifications.open')}
          aria-label={t('status.notifications')}
        >
          <Icon icon={unread > 0 ? BellDot : Bell} size={13} />
        </StatusItem>
      </div>
    </footer>
  )
}
