'use client'

import { Bell, BellDot, Box, Cpu, Layers, Monitor, MousePointer2, Sparkles, Triangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Icon, Popover, PopoverContent, PopoverTrigger, Spinner } from '@kivora/nextjs'
import { JobsPanel } from '@/components/jobs/JobsPanel'
import { NotificationsPanel } from '@/components/notifications/NotificationsPanel'
import { executeCommand } from '@/lib/commands/app-commands'
import { useAiStore } from '@/stores/ai-store'
import { isActive, useJobsStore } from '@/stores/jobs-store'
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
  const panelOpen = useJobsStore((s) => s.panelOpen)
  const setPanelOpen = useJobsStore((s) => s.setPanelOpen)
  const active = jobs.filter(isActive)
  const progressed = active.filter((j) => j.progress !== null)
  const avg = progressed.length ? Math.round((progressed.reduce((a, j) => a + j.progress!, 0) / progressed.length) * 100) : null
  const ai = useAiStore()
  const unread = useNotificationStore((s) => s.items.filter((n) => !n.read).length)
  const notificationsOpen = useNotificationStore((s) => s.panelOpen)
  const setNotificationsOpen = useNotificationStore((s) => s.setPanelOpen)

  const aiLabel = ai.mode === 'off' ? t('status.aiOff') : `${t(`status.ai.${ai.mode}`)}${ai.model ? ` · ${ai.model}` : ''}`
  const aiTooltip = ai.health === 'ok' ? t('status.aiOnline') : ai.health === 'error' ? t('status.aiOffline', { message: ai.healthMessage ?? '' }) : ai.health === 'checking' ? t('status.aiChecking') : t('menu.aiModels')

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

        <Popover open={panelOpen} onOpenChange={setPanelOpen}>
          <PopoverTrigger asChild>
            <StatusItem tooltip={t('menu.jobQueue')}>
              {active.length > 0 ? (
                <>
                  <Spinner size="sm" variant="muted" />
                  {t('status.jobsRunning', { count: active.length })}
                  {avg !== null && <span className="status-progress">{avg} %</span>}
                </>
              ) : (
                <>
                  <Icon icon={Cpu} size={12} />
                  {t('status.jobsIdle')}
                </>
              )}
            </StatusItem>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" sideOffset={6} className="jobs-popover">
            <JobsPanel />
          </PopoverContent>
        </Popover>
      </div>

      <div className="status-group">
        <StatusItem tooltip={aiTooltip} onClick={() => executeCommand('ai.models')} className={`ai-${ai.mode} ai-health-${ai.health}`}>
          <Icon icon={Sparkles} size={12} />
          {aiLabel}
        </StatusItem>

        <StatusItem tooltip={t('status.rendererTooltip')} onClick={() => executeCommand('app.preferences')}>
          <Icon icon={Monitor} size={12} />
          WebGL 2
        </StatusItem>

        <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
          <PopoverTrigger asChild>
            <StatusItem
              tooltip={unread > 0 ? t('status.notificationsUnread', { count: unread }) : t('status.notifications')}
              aria-label={t('status.notifications')}
              className={unread > 0 ? 'has-unread' : undefined}
            >
              <Icon icon={unread > 0 ? BellDot : Bell} size={13} />
              {unread > 0 && <span className="status-badge">{unread > 99 ? '99+' : unread}</span>}
            </StatusItem>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" sideOffset={6} className="jobs-popover">
            <NotificationsPanel />
          </PopoverContent>
        </Popover>
      </div>
    </footer>
  )
}
