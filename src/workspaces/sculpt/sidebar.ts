import {
  ArrowDownToLine, ArrowUpToLine, Blocks, Contrast, Eraser, Expand, Grid3x3, Hammer, Hand, Layers, Paintbrush, Pencil, Ruler, Scissors, Shapes, Shrink, Sparkles, Theater, Waves, Slash,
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
        tool('scrape', ArrowDownToLine), tool('fill', ArrowUpToLine), tool('clayBuildup', Blocks), tool('crease', Slash), tool('carve', Scissors), tool('polish', Sparkles), tool('polygroupPaint', Shapes),
      ],
    },
    { id: 'mask', layout: 'list', items: [action('maskInvert', Contrast), action('maskClear', Eraser)] },
    { id: 'topology', layout: 'list', items: [action('remesh', Grid3x3), action('subdivide', Layers)] },
  ],
}
