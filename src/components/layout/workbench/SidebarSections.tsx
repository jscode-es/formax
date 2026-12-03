'use client'

import { useTranslation } from 'react-i18next'
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger, Button, Icon, Tooltip, TooltipContent, TooltipTrigger,
} from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { useToolStore } from '@/stores/tool-store'
import type { WorkspaceId } from '@/workspaces/registry'
import type { SidebarItem, SidebarSection } from '@/workspaces/types'

interface ItemProps {
  item: SidebarItem
  workspace: WorkspaceId
  layout: SidebarSection['layout']
}

function SidebarItemButton({ item, workspace, layout }: ItemProps) {
  const { t } = useTranslation()
  const activeTool = useToolStore((s) => s.active[workspace])
  const setTool = useToolStore((s) => s.setTool)
  const label = t(`tools.${item.id}`)
  const active = item.kind === 'tool' && activeTool === item.id

  const run = () => {
    if (item.kind === 'tool') {
      setTool(workspace, item.id)
      executeCommand(`${workspace}.tool.${item.id}`)
    } else {
      executeCommand(`${workspace}.${item.id}`)
    }
  }

  if (layout === 'list') {
    return (
      <Button variant="ghost" size="sm" className={active ? 'sidebar-row active' : 'sidebar-row'} onClick={run}>
        <Icon icon={item.icon} size={15} />
        <span>{label}</span>
      </Button>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          className={active ? 'sidebar-tile active' : 'sidebar-tile'}
          aria-pressed={item.kind === 'tool' ? active : undefined}
          onClick={run}
        >
          <Icon icon={item.icon} size={18} strokeWidth={1.6} />
          <span>{label}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm" side="right">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

/** Renders a workspace's side bar sections as collapsible groups. */
export function SidebarSections({ sections, workspace }: { sections: SidebarSection[]; workspace: WorkspaceId }) {
  const { t } = useTranslation()

  return (
    <Accordion type="multiple" defaultValue={sections.map((s) => s.id)} className="sidebar-sections">
      {sections.map((section) => (
        <AccordionItem key={section.id} value={section.id} className="sidebar-section">
          <AccordionTrigger className="sidebar-section-title">{t(`sidebar.${section.id}`)}</AccordionTrigger>
          <AccordionContent>
            <div className={section.layout === 'grid' ? 'sidebar-grid' : 'sidebar-list'}>
              {section.items.map((item) => (
                <SidebarItemButton key={item.id} item={item} workspace={workspace} layout={section.layout} />
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
