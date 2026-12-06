'use client'

import { useCallback, useState } from 'react'
import { Select } from '@kivora/nextjs'

/**
 * Kivora's Select, with its list drawn on top of everything when it sits in a side panel. Panel
 * sections (accordions) clip what overflows them, which cut the list off; outside dialogs the
 * list is portalled to <body> with fixed positioning. Inside a dialog it stays inline: the dialog
 * does not clip it, and a list outside the dialog would count as a click outside and close it.
 */
export const AppSelect = ((props: Parameters<typeof Select>[0]) => {
  const [portal, setPortal] = useState<HTMLElement | null>(null)
  // Callback ref: knows where the select is as soon as it mounts.
  const where = useCallback((el: HTMLDivElement | null) => {
    if (el) setPortal(el.closest('[role="dialog"]') ? null : document.body)
  }, [])
  return (
    <div ref={where} className="app-select">
      <Select
        {...props}
        {...(portal ? { menuPortalTarget: portal, menuPosition: 'fixed' as const } : {})}
        styles={{ ...props.styles, menuPortal: (base) => ({ ...base, zIndex: 1000 }) }}
      />
    </div>
  )
}) as typeof Select
