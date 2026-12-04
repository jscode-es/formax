import { useEffect } from 'react'
import { executeCommand } from '@/lib/commands/app-commands'
import { useTimelineStore } from '@/stores/timeline-store'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/**
 * Blender-like shortcuts, active while the timeline is mounted:
 * Space play/pause · ←/→ frame · Shift+←/→ start/end · ↑/↓ next/prev keyframe · I insert keyframe
 */
export function useTimelineShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
      const t = useTimelineStore.getState()
      switch (e.key) {
        case ' ':
          t.togglePlay()
          break
        case 'ArrowLeft':
          if (e.shiftKey) t.jumpToStart()
          else t.step(-1)
          break
        case 'ArrowRight':
          if (e.shiftKey) t.jumpToEnd()
          else t.step(1)
          break
        case 'ArrowUp':
          t.jumpToKeyframe(1)
          break
        case 'ArrowDown':
          t.jumpToKeyframe(-1)
          break
        case 'i':
        case 'I':
          executeCommand('animation.toggleKey')
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
