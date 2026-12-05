import { BookmarkPlus, Brush, CirclePlus, Copy, Eraser, Fingerprint, Library, PaintBucket, Pipette, Sparkles } from 'lucide-react'
import { action, tool, type SidebarDefinition } from '../types'

export const paintMaterialsSidebar: SidebarDefinition = {
  sections: [
    {
      id: 'paintBrushes',
      layout: 'grid',
      items: [
        tool('brush', Brush), tool('eraser', Eraser), tool('fill', PaintBucket),
        tool('clone', Copy), tool('smudge', Fingerprint), tool('picker', Pipette),
      ],
    },
    {
      id: 'materials',
      layout: 'list',
      items: [action('newMaterial', CirclePlus), action('saveMaterial', BookmarkPlus), action('materialLibrary', Library), action('aiTexture', Sparkles)],
    },
  ],
}
