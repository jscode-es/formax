import { useEffect } from 'react'
import { executeCommand } from '@/lib/commands/app-commands'
import { comboFromEvent, findBinding } from '@/lib/keymap/keymap'
import { useEditStore } from '@/stores/edit-store'
import { useCanvas2DStore } from '@/stores/canvas2d-store'
import { usePaintStore } from '@/stores/paint-store'
import { useSculptStore } from '@/stores/sculpt-store'
import { useWeightPaintStore } from '@/stores/weight-paint-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** Dispatches the central keymap (src/lib/keymap). Panel-local shortcuts (timeline…) live in their own hooks. */
export function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target)) return
      const binding = findBinding(comboFromEvent(e), {
        workspace: useWorkspaceStore.getState().active,
        editMode: useEditStore.getState().active,
        sculptMode: useSculptStore.getState().binding !== null,
        paintMode: usePaintStore.getState().binding !== null,
        canvasMode: useCanvas2DStore.getState().binding !== null,
        weightMode: useWeightPaintStore.getState().binding !== null,
      })
      if (!binding) return
      e.preventDefault()
      executeCommand(binding.command)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
