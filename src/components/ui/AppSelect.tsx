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
/**
 * A modal dialog blocks wheel scrolling outside its own DOM (react-remove-scroll cancels the
 * event), and the portalled list lives under <body>, so the wheel did nothing on it. When the
 * event reaches the window already cancelled and it happened over one of our lists, scroll the
 * list by hand. Outside dialogs nothing cancels the event and the browser scrolls it as usual.
 */
let wheelPatched = false
function patchWheel(win: Window) {
  if (wheelPatched) return
  wheelPatched = true
  win.addEventListener(
    'wheel',
    (e) => {
      if (!e.defaultPrevented || !(e.target instanceof Element)) return
      const list = e.target.closest<HTMLElement>('.app-select-menu-list')
      if (!list) return
      const step = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? list.clientHeight : 1
      list.scrollTop += e.deltaY * step
    },
    { passive: true },
  )
}

export const AppSelect = ((props: Parameters<typeof Select>[0]) => {
  const [portal, setPortal] = useState<HTMLElement | null>(null)
  // Callback ref: <body> is only known on the client, once the select is mounted.
  const mounted = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    setPortal(el.ownerDocument.body)
    if (el.ownerDocument.defaultView) patchWheel(el.ownerDocument.defaultView)
  }, [])
  return (
    <div ref={mounted} className="app-select">
      <Select
        {...props}
        {...(portal ? { menuPortalTarget: portal, menuPosition: 'fixed' as const } : {})}
        classNames={{
          ...props.classNames,
          menuList: (state) => [props.classNames?.menuList?.(state), 'app-select-menu-list'].filter(Boolean).join(' '),
        }}
        styles={{ ...props.styles, menuPortal: (base) => ({ ...base, zIndex: 1000, pointerEvents: 'auto' }) }}
      />
    </div>
  )
}) as typeof Select
