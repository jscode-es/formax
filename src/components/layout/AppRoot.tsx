'use client'

import '@/i18n'
import { useEffect } from 'react'
import { AppDialogs } from '@/components/dialogs/AppDialogs'
import { SplashScreen } from '@/components/splash/SplashScreen'
import { useGlobalShortcuts } from '@/hooks/use-global-shortcuts'
import { installAgentToolHost } from '@/lib/agent/agent-session'
import { installSculptMode } from '@/lib/sculpt/sculpt-mode'
import { installPaintMode } from '@/lib/paint/paint-mode'
import { installAnimation } from '@/lib/animation/animation-mode'
import { installWeightPaintMode } from '@/lib/rig/weight-paint-mode'
import { checkUpdatesOnStart } from '@/lib/app/updates'
import { installPlugins } from '@/lib/plugins/plugin-manager'
import { installSeamMode } from '@/lib/uv/seam-mode'
import { installRetopoMode } from '@/lib/retopo/retopo-mode'
import { installCanvasMode } from '@/lib/canvas2d/canvas-mode'
import { runBoot } from '@/lib/boot/run-boot'
import { handleCloseRequest } from '@/lib/project/project-files'
import { useAppStore } from '@/stores/app-store'
import { MainInterface } from './MainInterface'
import { StatusBar } from './status-bar/StatusBar'
import { TitleBar } from './title-bar/TitleBar'

export function AppRoot() {
  const phase = useAppStore((s) => s.phase)
  useGlobalShortcuts()

  useEffect(() => {
    void runBoot()
  }, [])

  // AI agent CLIs call ForMax tools through the MCP server; the renderer runs them.
  useEffect(() => installAgentToolHost(), [])
  useEffect(() => installSculptMode(), [])
  useEffect(() => installPaintMode(), [])
  useEffect(() => installAnimation(), [])
  useEffect(() => installWeightPaintMode(), [])
  useEffect(() => checkUpdatesOnStart(), [])
  useEffect(() => installSeamMode(), [])
  useEffect(() => installRetopoMode(), [])
  useEffect(() => installCanvasMode(), [])
  useEffect(() => installPlugins(), [])

  // Closing the window (title bar, Alt+F4, OS) goes through the unsaved-changes check.
  useEffect(() => window.formax?.window.onCloseRequested(() => void handleCloseRequest()), [])

  return (
    <div className="app-root">
      <TitleBar />
      <div className="app-content">{phase === 'ready' ? <MainInterface /> : <SplashScreen />}</div>
      {phase === 'ready' && <StatusBar />}
      <AppDialogs />
    </div>
  )
}
