import {
  Expand, FlipHorizontal2, FlipVertical2, Grid3x3, Hammer, Hand, Layers, Pencil, Ruler, Shrink, Theater, Waves, Axis3d,
} from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const sculptSidebar: SidebarDefinition = {
  sections: [
    {
      id: 'brushes',
      layout: 'grid',
      items: [
        tool('draw', Pencil), tool('clay', Hammer), tool('smooth', Waves), tool('flatten', Ruler),
        tool('pinch', Shrink), tool('inflate', Expand), tool('grab', Hand), tool('mask', Theater),
      ],
    },
    {
      id: 'symmetry',
      layout: 'grid',
      items: [tool('symmetryX', FlipHorizontal2), tool('symmetryY', FlipVertical2), tool('symmetryZ', Axis3d)],
    },
    { id: 'topology', layout: 'list', items: [action('remesh', Grid3x3), action('multires', Layers)] },
  ],
}
