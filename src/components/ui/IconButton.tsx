'use client'

import type { LucideIcon } from 'lucide-react'
import { Button, Icon, Tooltip, TooltipContent, TooltipTrigger } from '@kivora/nextjs'

interface IconButtonProps {
  icon: LucideIcon
  label: string
  shortcut?: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

/** Ghost icon button with tooltip, built on Kivora. */
export function IconButton({ icon, label, shortcut, active, disabled, onClick }: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          className={active ? 'icon-button active' : 'icon-button'}
          onClick={onClick}
        >
          <Icon icon={icon} size={15} />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">
        {label}
        {shortcut && <span className="tooltip-shortcut">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  )
}
