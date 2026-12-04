import {
  Contrast, Eraser, Expand, Grid3x3, Hammer, Hand, Layers, Paintbrush, Pencil, Ruler, Shrink, Theater, Waves,
} from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const sculptSidebar: SidebarDefinition = {
  sections: [
    {
      id: 'brushes',
      layout: 'grid',
      items: [
        tool('draw', Pencil), tool('clay', Hammer), tool('smooth', Waves), tool('flatten', Ruler),
        tool('pinch', Shrink), tool('inflate', Expand), tool('grab', Hand), tool('mask', Theater), tool('paint', Paintbrush),
      ],
    },
    { id: 'mask', layout: 'list', items: [action('maskInvert', Contrast), action('maskClear', Eraser)] },
    { id: 'topology', layout: 'list', items: [action('remesh', Grid3x3), action('multires', Layers)] },
  ],
}
