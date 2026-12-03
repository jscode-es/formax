'use client'

import { ChevronUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Icon, Menu, MenuContent, MenuItem, MenuTrigger } from '@kivora/nextjs'
import { useLayoutStore } from '@/stores/layout-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { WORKSPACES } from '@/workspaces/registry'

export function WorkspaceSwitcher() {
  const { t } = useTranslation()
  const active = useWorkspaceStore((s) => s.active)
  const setActive = useWorkspaceStore((s) => s.setActive)
  const current = WORKSPACES.find((w) => w.id === active) ?? WORKSPACES[0]!

  return (
    <Menu>
      <MenuTrigger className="status-item status-workspace" aria-label={t('status.workspace')}>
        <Icon icon={current.icon} size={13} />
        <span>{t(`workspaces.${current.id}`)}</span>
        <Icon icon={ChevronUp} size={11} />
      </MenuTrigger>
      <MenuContent side="top" align="start" sideOffset={4} className="menu-content">
        {WORKSPACES.map((w) => (
          <MenuItem key={w.id} onSelect={() => {
              setActive(w.id)
              useLayoutStore.getState().setSidebarView('workspace')
            }} className={w.id === active ? 'menu-item-active' : undefined}>
            <Icon icon={w.icon} size={14} />
            {t(`workspaces.${w.id}`)}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
