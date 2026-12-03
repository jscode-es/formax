import { Camera, Image, Lamp, RotateCw, Sun } from 'lucide-react'
import { action, type SidebarDefinition } from '../types'

export const renderSidebar: SidebarDefinition = {
  sections: [
    { id: 'cameras', layout: 'list', items: [action('addCamera', Camera)] },
    { id: 'lighting', layout: 'list', items: [action('hdri', Sun), action('threePointLight', Lamp)] },
    { id: 'output', layout: 'list', items: [action('renderImage', Image), action('renderTurntable', RotateCw)] },
  ],
}
