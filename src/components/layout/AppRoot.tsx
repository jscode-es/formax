'use client'

import '@/i18n'
import { useEffect } from 'react'
import { SplashScreen } from '@/components/splash/SplashScreen'
import { useGlobalShortcuts } from '@/hooks/use-global-shortcuts'
import { runBoot } from '@/lib/boot/run-boot'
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

  return (
    <div className="app-root">
      <TitleBar />
      <div className="app-content">{phase === 'ready' ? <MainInterface /> : <SplashScreen />}</div>
      {phase === 'ready' && <StatusBar />}
    </div>
  )
}
