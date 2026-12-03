import {
  ArrowUpFromLine, Blend, Box, Cone, Magnet, Triangle, Cylinder, Globe, Move, MousePointer2, Rotate3d, Scale3d, Scissors,
  Slice, Square, SquareDashed, SquaresIntersect, SquaresSubtract, SquaresUnite, Torus, Spline,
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
      items: [tool('select', MousePointer2), tool('move', Move), tool('rotate', Rotate3d), tool('scale', Scale3d)],
    },
    {
      id: 'meshEdit',
      layout: 'list',
      items: [
        tool('extrude', ArrowUpFromLine), tool('inset', SquareDashed), tool('bevel', Spline),
        tool('loopCut', Slice), tool('knife', Scissors),
      ],
    },
    {
      id: 'cleanup',
      layout: 'list',
      items: [action('smoothNormals', Blend), action('flatNormals', Triangle), action('mergeByDistance', Magnet)],
    },
    {
      id: 'boolean',
      layout: 'grid',
      items: [action('union', SquaresUnite), action('difference', SquaresSubtract), action('intersect', SquaresIntersect)],
    },
  ],
}
