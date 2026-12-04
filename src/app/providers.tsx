'use client'

import type { ReactNode } from 'react'
import { KivoraProvider, Toaster, TooltipProvider } from '@kivora/nextjs'
import { useThemeStore } from '@/lib/settings/theme'

export default function Providers({ children }: { children: ReactNode }) {
  const theme = useThemeStore((s) => s.resolved)
  return (
    <KivoraProvider colorMode={theme}>
      <TooltipProvider delayDuration={400}>{children}</TooltipProvider>
      <Toaster position="bottom-right" theme={theme} />
    </KivoraProvider>
  )
}
