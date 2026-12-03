import { CircleDashed, Mountain, Package, Ruler, Scaling, ShieldCheck, Wrench } from 'lucide-react'
import { action, type SidebarDefinition } from '../types'

export const print3dSidebar: SidebarDefinition = {
  sections: [
    { id: 'checks', layout: 'list', items: [action('checkManifold', ShieldCheck), action('checkThickness', Ruler), action('checkOverhangs', Mountain)] },
    { id: 'repair', layout: 'list', items: [action('autoRepair', Wrench), action('makeSolid', Package)] },
    { id: 'prepare', layout: 'list', items: [action('scaleToSize', Scaling), action('hollow', CircleDashed)] },
  ],
}
