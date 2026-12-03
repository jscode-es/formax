import { useEffect } from 'react'
import { executeCommand } from '@/lib/commands/app-commands'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/**
 * App-wide shortcuts. Workspace-specific ones (timeline…) live in their own hooks.
 * TODO(B2.7): replace with a central, user-configurable keymap.
 */
const KEYMAP: { match: (e: KeyboardEvent) => boolean; command: string }[] = [
  { match: (e) => e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'z', command: 'edit.undo' },
  { match: (e) => e.ctrlKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')), command: 'edit.redo' },
  { match: (e) => e.key === 'Delete' || (e.key === 'x' && !e.ctrlKey && !e.altKey), command: 'edit.delete' },
  { match: (e) => e.shiftKey && !e.ctrlKey && e.key.toLowerCase() === 'd', command: 'edit.duplicate' },
  { match: (e) => e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'a', command: 'selection.all' },
  { match: (e) => e.altKey && e.key.toLowerCase() === 'a', command: 'selection.none' },
  { match: (e) => e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'i', command: 'selection.invert' },
  { match: (e) => e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'n', command: 'project.new' },
  { match: (e) => e.key === 'F11', command: 'view.fullscreen' },
  { match: (e) => !e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f', command: 'view.frameSelection' },
]

export function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      const hit = KEYMAP.find((k) => k.match(e))
      if (!hit) return
      e.preventDefault()
      executeCommand(hit.command)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
