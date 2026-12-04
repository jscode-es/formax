import { Brush, Crop, Eraser, FileDown, FilePlus2, ImagePlus, LayoutGrid, MousePointer2, PaintBucket, Pipette, Shapes, Shirt, Type } from 'lucide-react'
import { CanvasList } from '@/components/canvas2d/CanvasList'
import { action, tool, type SidebarDefinition } from '../types'

export const design2dSidebar: SidebarDefinition = {
  custom: CanvasList,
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
      items: [action('newCanvas', FilePlus2), action('importImage', ImagePlus), action('exportPng', FileDown), action('useAsTexture', Shirt), action('spriteSheet', LayoutGrid)],
    },
  ],
}
