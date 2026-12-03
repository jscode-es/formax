import { Flame, LayoutGrid, Projector, Ruler, Scissors, Spline, WandSparkles } from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const uvTexturesSidebar: SidebarDefinition = {
  sections: [
    {
      id: 'unwrap',
      layout: 'list',
      items: [action('smartUnwrap', WandSparkles), action('unwrapSeams', Scissors), action('projectFromView', Projector)],
    },
    { id: 'seams', layout: 'grid', items: [tool('markSeam', Spline), tool('straighten', Ruler)] },
    { id: 'atlas', layout: 'list', items: [action('packIslands', LayoutGrid), action('bakeMaps', Flame)] },
  ],
}
