'use client'

import { useEffect, type ReactNode } from 'react'
import { KivoraProvider, Toaster, TooltipProvider } from '@kivora/nextjs'
import { useThemeStore } from '@/lib/settings/theme'
import { initRendererSentry } from '@/lib/monitoring/sentry-renderer'

export default function Providers({ children }: { children: ReactNode }) {
  const theme = useThemeStore((s) => s.resolved)
  useEffect(() => initRendererSentry(), [])
  return (
    <KivoraProvider colorMode={theme}>
      <TooltipProvider delayDuration={400}>{children}</TooltipProvider>
      <Toaster position="bottom-right" theme={theme} />
    </KivoraProvider>
  )
}
