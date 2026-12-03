import { History, Wand2 } from 'lucide-react'
import { action, type SidebarDefinition } from '../types'
import { AiReferences } from './AiReferences'

export const aiSidebar: SidebarDefinition = {
  custom: AiReferences,
  sections: [
    { id: 'aiRecent', layout: 'list', items: [action('generationHistory', History), action('aiPresets', Wand2)] },
  ],
}
