import { Camera, LayoutGrid, Image, Lamp, Lightbulb, RotateCw, Sun, SunDim, Flashlight } from 'lucide-react'
import { action, type SidebarDefinition } from '../types'

export const renderSidebar: SidebarDefinition = {
  sections: [
    { id: 'cameras', layout: 'list', items: [action('addCamera', Camera)] },
    {
      id: 'lighting',
      layout: 'list',
      items: [action('hdri', SunDim), action('threePointLight', Lamp), action('addPointLight', Lightbulb), action('addSunLight', Sun), action('addSpotLight', Flashlight)],
    },
    { id: 'output', layout: 'list', items: [action('renderImage', Image), action('renderTurntable', RotateCw), action('renderSpriteSheet', LayoutGrid)] },
  ],
}
