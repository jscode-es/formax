'use client'

import { useFormaxApi } from '@/hooks/use-formax-api'
import { useAppStore } from '@/stores/app-store'
import { AppLogo } from './AppLogo'
import { CommandCenter } from './CommandCenter'
import { LayoutToggles } from './LayoutToggles'
import { MenuBar } from './MenuBar'
import { WindowControls } from './WindowControls'

/**
 * Custom VS Code–style title bar (the native frame is disabled in Electron).
 * While booting only the logo and window controls are shown.
 */
export function TitleBar() {
  const ready = useAppStore((s) => s.phase === 'ready')
  const api = useFormaxApi()

  const isMac = api?.platform === 'darwin'

  return (
    <header
      className={isMac ? 'title-bar title-bar-mac' : 'title-bar'}
      onDoubleClick={api && !isMac ? () => api.window.toggleMaximize() : undefined}
    >
      <div className="title-bar-left">
        {!isMac && <AppLogo />}
        {ready && <MenuBar />}
      </div>
      <div className="title-bar-center">{ready && <CommandCenter />}</div>
      <div className="title-bar-right">
        {ready && <LayoutToggles />}
        {api && !isMac && <WindowControls api={api} />}
      </div>
    </header>
  )
}
