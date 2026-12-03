'use client'

import type { ReactNode } from 'react'
import { KivoraProvider, Toaster, TooltipProvider } from '@kivora/nextjs'

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <KivoraProvider colorMode="dark">
      <TooltipProvider delayDuration={400}>{children}</TooltipProvider>
      <Toaster position="bottom-right" theme="dark" />
    </KivoraProvider>
  )
}
