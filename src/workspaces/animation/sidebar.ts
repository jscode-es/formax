import { ChartSpline, CirclePlus, Diamond, Layers, Sparkles, Video } from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const animationSidebar: SidebarDefinition = {
  sections: [
    { id: 'clips', layout: 'list', items: [action('newClip', CirclePlus), action('aiAnimation', Sparkles), action('importMocap', Video)] },
    { id: 'animTools', layout: 'grid', items: [tool('keyframe', Diamond), tool('curves', ChartSpline), tool('onionSkin', Layers)] },
  ],
}
