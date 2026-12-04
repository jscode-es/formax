import { Boxes, ChartScatter, Grid3x3, Magnet, Minimize2, Move, PenTool, Rows3, Wind } from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const retopologySidebar: SidebarDefinition = {
  sections: [
    { id: 'autoRetopo', layout: 'list', items: [action('quadRemesh', Grid3x3), action('voxelRemesh', Boxes), action('decimate', Minimize2), action('reconstruct', ChartScatter)] },
    { id: 'manualRetopo', layout: 'grid', items: [tool('drawQuads', PenTool), tool('strip', Rows3), tool('tweak', Move), tool('relax', Wind), tool('snapToSurface', Magnet)] },
  ],
}
