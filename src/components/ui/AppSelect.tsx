'use client'

import { useCallback, useState } from 'react'
import { Select } from '@kivora/nextjs'

/**
 * Kivora's Select with its list drawn on top of everything: panel sections (accordions) and
 * dialogs clip what overflows them, which cut the list off, so the list is portalled to <body>
 * with fixed positioning. Inside a dialog this still works: the portal is part of the dialog's
 * React tree, so Radix does not take a click on it as a click outside; the list only needs
 * pointer events back, which a modal dialog turns off for everything outside it.
 */
export const AppSelect = ((props: Parameters<typeof Select>[0]) => {
  const [portal, setPortal] = useState<HTMLElement | null>(null)
  // Callback ref: <body> is only known on the client, once the select is mounted.
  const mounted = useCallback((el: HTMLDivElement | null) => {
    if (el) setPortal(el.ownerDocument.body)
  }, [])
  return (
    <div ref={mounted} className="app-select">
      <Select
        {...props}
        {...(portal ? { menuPortalTarget: portal, menuPosition: 'fixed' as const } : {})}
        styles={{ ...props.styles, menuPortal: (base) => ({ ...base, zIndex: 1000, pointerEvents: 'auto' }) }}
      />
    </div>
  )
}) as typeof Select
