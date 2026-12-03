'use client'

import { Library, Settings } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Tooltip, TooltipContent, TooltipTrigger } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { useLayoutStore } from '@/stores/layout-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { WORKSPACES, type WorkspaceId } from '@/workspaces/registry'
import type { LucideIcon } from 'lucide-react'

function ActivityButton({ icon, label, active, onClick }: { icon: LucideIcon; label: string; active?: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-pressed={active}
          className={active ? 'activity-item active' : 'activity-item'}
          onClick={onClick}
        >
          <Icon icon={icon} size={20} strokeWidth={1.6} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right" size="sm">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

/** Vertical icon bar: one entry per workspace. Clicking the active one collapses the side bar. */
export function ActivityBar() {
  const { t } = useTranslation()
  const active = useWorkspaceStore((s) => s.active)
  const setActive = useWorkspaceStore((s) => s.setActive)
  const sidebarOpen = useLayoutStore((s) => s.panels.left)
  const view = useLayoutStore((s) => s.sidebarView)
  const togglePanel = useLayoutStore((s) => s.togglePanel)
  const setView = useLayoutStore((s) => s.setSidebarView)

  /** Clicking the entry that is already shown collapses the side bar (VS Code behaviour). */
  const open = (nextView: 'workspace' | 'library', isCurrent: boolean, apply: () => void) => {
    if (isCurrent && sidebarOpen) {
      togglePanel('left')
      return
    }
    apply()
    setView(nextView)
    if (!sidebarOpen) togglePanel('left')
  }

  const selectWorkspace = (id: WorkspaceId) => open('workspace', view === 'workspace' && id === active, () => setActive(id))
  const selectLibrary = () => open('library', view === 'library', () => {})

  return (
    <nav className="activity-bar" aria-label={t('status.workspace')}>
      <div className="activity-group">
        <ActivityButton
          icon={Library}
          label={t('library.title')}
          active={view === 'library' && sidebarOpen}
          onClick={selectLibrary}
        />
        <span className="activity-divider" />
        {WORKSPACES.map((w) => (
          <ActivityButton
            key={w.id}
            icon={w.icon}
            label={t(`workspaces.${w.id}`)}
            active={view === 'workspace' && w.id === active && sidebarOpen}
            onClick={() => selectWorkspace(w.id)}
          />
        ))}
      </div>
      <div className="activity-group">
        <ActivityButton icon={Settings} label={t('menu.preferences')} onClick={() => executeCommand('app.preferences')} />
      </div>
    </nav>
  )
}
