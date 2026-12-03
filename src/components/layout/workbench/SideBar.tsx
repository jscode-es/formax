'use client'

import { useTranslation } from 'react-i18next'
import { ScrollArea } from '@kivora/nextjs'
import { LibraryPanel } from '@/components/library/LibraryPanel'
import { useLayoutStore } from '@/stores/layout-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { SIDEBARS } from '@/workspaces/sidebars'
import { PanelHeader } from './PanelHeader'
import { SidebarSections } from './SidebarSections'

/** Content of the active activity-bar entry, defined per workspace in src/workspaces/<id>/sidebar.ts. */
export function SideBar() {
  const { t } = useTranslation()
  const active = useWorkspaceStore((s) => s.active)
  const view = useLayoutStore((s) => s.sidebarView)
  const { custom: Custom, sections } = SIDEBARS[active]

  if (view === 'library') return <LibraryPanel />

  return (
    <aside className="side-bar">
      <PanelHeader title={t(`workspaces.${active}`)} />
      <ScrollArea className="panel-body">
        {/* key resets the content state when switching workspaces */}
        <div key={active} className="sidebar-content">
          {Custom && <Custom />}
          <SidebarSections sections={sections} workspace={active} />
        </div>
      </ScrollArea>
    </aside>
  )
}
