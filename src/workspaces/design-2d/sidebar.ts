import { Brush, Crop, Eraser, FilePlus2, ImagePlus, LayoutGrid, MousePointer2, PaintBucket, Pipette, Shapes, Type } from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const design2dSidebar: SidebarDefinition = {
  sections: [
    {
      id: 'drawTools',
      layout: 'grid',
      items: [
        tool('select', MousePointer2), tool('brush', Brush), tool('eraser', Eraser), tool('fill', PaintBucket),
        tool('shape', Shapes), tool('text', Type), tool('crop', Crop), tool('picker', Pipette),
      ],
    },
    {
      id: 'canvas',
      layout: 'list',
      items: [action('newCanvas', FilePlus2), action('importImage', ImagePlus), action('spriteSheet', LayoutGrid)],
    },
  ],
}
