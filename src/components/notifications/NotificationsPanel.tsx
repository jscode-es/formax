'use client'

import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Empty, EmptyDescription, Icon } from '@kivora/nextjs'
import { useNotificationStore, type NotificationLevel } from '@/stores/notification-store'

const ICONS: Record<NotificationLevel, LucideIcon> = { success: CircleCheck, error: CircleAlert, warning: TriangleAlert, info: Info }

/** Relative time ("hace 3 min"), in the interface language. */
function ago(time: number, lang: string): string {
  const s = Math.round((Date.now() - time) / 1000)
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' })
  if (s < 45) return rtf.format(0, 'second')
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute')
  if (s < 86_400) return rtf.format(-Math.round(s / 3600), 'hour')
  return rtf.format(-Math.round(s / 86_400), 'day')
}

/** History of the toasts of this session (status-bar bell). */
export function NotificationsPanel() {
  const { t, i18n } = useTranslation()
  const items = useNotificationStore((s) => s.items)
  const remove = useNotificationStore((s) => s.remove)
  const clear = useNotificationStore((s) => s.clear)

  return (
    <div className="jobs-panel notifications-panel">
      <div className="jobs-header">
        <strong>{t('status.notifications')}</strong>
        {items.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clear}>
            {t('notifications.clear')}
          </Button>
        )}
      </div>
      {items.length === 0 ? (
        <Empty size="sm">
          <EmptyDescription>{t('notifications.empty')}</EmptyDescription>
        </Empty>
      ) : (
        <div className="jobs-list">
          {items.map((n) => (
            <div key={n.id} className={`job-row notification-row level-${n.level}`}>
              <span className="job-icon">
                <Icon icon={ICONS[n.level]} size={14} />
              </span>
              <div className="job-body">
                <div className="job-title">
                  <span className="notification-message">{n.message}</span>
                  <span className="job-status">{ago(n.time, i18n.language)}</span>
                </div>
                {n.description && <p className="notification-description">{n.description}</p>}
              </div>
              <Button variant="ghost" size="icon" className="icon-button" aria-label={t('notifications.remove')} onClick={() => remove(n.id)}>
                <Icon icon={X} size={13} />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
