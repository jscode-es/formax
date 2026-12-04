import { Eraser, Flame, LayoutGrid, Projector, Ruler, Scissors, Shapes, Spline, WandSparkles } from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const uvTexturesSidebar: SidebarDefinition = {
  sections: [
    {
      id: 'unwrap',
      layout: 'list',
      items: [action('smartUnwrap', WandSparkles), action('unwrapSeams', Scissors), action('projectFromView', Projector)],
    },
    { id: 'seams', layout: 'grid', items: [tool('markSeam', Spline), tool('straighten', Ruler)] },
    { id: 'seamActions', layout: 'list', items: [action('seamsFromIslands', Shapes), action('clearSeams', Eraser)] },
    { id: 'atlas', layout: 'list', items: [action('packIslands', LayoutGrid), action('bakeMaps', Flame)] },
  ],
}
