import {
  ArrowDownToLine, ArrowUpFromLine, Blend, Box, Combine, Cone, Magnet, PenTool, Trash2, Triangle, Cylinder, Globe, Move, MousePointer2, Rotate3d, Scale3d, Scissors,
  Slice, Square, SquareDashed, Ruler, SquaresIntersect, SquaresSubtract, SquaresUnite, Torus, Spline, Ungroup,
} from 'lucide-react'
import { Outliner } from '@/components/outliner/Outliner'
import { action, tool, type SidebarDefinition } from '../types'

export const modelingSidebar: SidebarDefinition = {
  custom: Outliner,
  sections: [
    {
      id: 'primitives',
      layout: 'grid',
      items: [
        action('cube', Box), action('sphere', Globe), action('cylinder', Cylinder),
        action('cone', Cone), action('torus', Torus), action('plane', Square),
      ],
    },
    {
      id: 'transform',
      layout: 'grid',
      items: [tool('select', MousePointer2), tool('move', Move), tool('rotate', Rotate3d), tool('scale', Scale3d), action('dropToGround', ArrowDownToLine)],
    },
    {
      id: 'meshEdit',
      layout: 'list',
      items: [
        action('toggleEdit', PenTool), action('extrude', ArrowUpFromLine), action('inset', SquareDashed),
        action('loopCut', Slice), action('bevel', Spline), action('knife', Scissors), action('deleteElements', Trash2),
      ],
    },
    {
      id: 'cleanup',
      layout: 'list',
      items: [action('smoothNormals', Blend), action('flatNormals', Triangle), action('mergeByDistance', Magnet), action('hardSurface', Ruler)],
    },
    {
      id: 'boolean',
      layout: 'grid',
      items: [action('union', SquaresUnite), action('difference', SquaresSubtract), action('intersect', SquaresIntersect), action('join', Combine), action('separate', Ungroup)],
    },
  ],
}
