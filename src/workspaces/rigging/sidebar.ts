import { Bone, Brush, FlipHorizontal2, Link2, Move, PersonStanding, RotateCcw, Unlink } from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const riggingSidebar: SidebarDefinition = {
  sections: [
    { id: 'skeleton', layout: 'list', items: [action('autoRig', PersonStanding), action('addBone', Bone), action('mirrorBones', FlipHorizontal2)] },
    { id: 'skinning', layout: 'list', items: [action('bindSkin', Link2), action('unbindSkin', Unlink), action('resetPose', RotateCcw)] },
    { id: 'riggingTools', layout: 'grid', items: [tool('poseBone', Move), tool('weightPaint', Brush), tool('ik', Link2)] },
  ],
}
