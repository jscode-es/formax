'use client'

import { forwardRef, type ReactNode } from 'react'
import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@kivora/nextjs'

interface StatusItemProps extends React.ComponentPropsWithoutRef<typeof Button> {
  tooltip: string
  children: ReactNode
}

/** Clickable status bar entry with tooltip. */
export const StatusItem = forwardRef<HTMLButtonElement, StatusItemProps>(function StatusItem(
  { tooltip, children, className, ...props },
  ref,
) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button ref={ref} variant="ghost" size="sm" className={`status-item ${className ?? ''}`} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm" side="top">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
})
