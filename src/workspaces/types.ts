import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'

/**
 * tool   → selectable, stays active (move, brush…)
 * action → runs once (add cube, auto-unwrap…)
 */
export type SidebarItemKind = 'tool' | 'action'

export interface SidebarItem {
  /** Also the i18n key: tools.<id> */
  id: string
  icon: LucideIcon
  kind: SidebarItemKind
}

export interface SidebarSection {
  /** Also the i18n key: sidebar.<id> */
  id: string
  layout: 'grid' | 'list'
  items: SidebarItem[]
}

export interface SidebarDefinition {
  /** Optional custom block rendered above the sections. */
  custom?: ComponentType
  sections: SidebarSection[]
}

export const tool = (id: string, icon: LucideIcon): SidebarItem => ({ id, icon, kind: 'tool' })
export const action = (id: string, icon: LucideIcon): SidebarItem => ({ id, icon, kind: 'action' })
