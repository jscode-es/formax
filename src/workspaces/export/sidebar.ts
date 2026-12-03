import { FileBox, Gamepad, Gamepad2, Globe, Joystick, Printer } from 'lucide-react'
import { action, type SidebarDefinition } from '../types'

export const exportSidebar: SidebarDefinition = {
  sections: [
    {
      id: 'exportProfiles',
      layout: 'list',
      items: [
        action('profileUnity', Gamepad2), action('profileUnreal', Gamepad), action('profileGodot', Joystick),
        action('profileWeb', Globe), action('profilePrint', Printer),
      ],
    },
    {
      id: 'formats',
      layout: 'grid',
      items: [action('glb', FileBox), action('fbx', FileBox), action('obj', FileBox), action('stl', FileBox), action('usd', FileBox), action('threeMf', FileBox)],
    },
  ],
}
