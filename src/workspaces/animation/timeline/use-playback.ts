import { useEffect } from 'react'
import { useTimelineStore } from '@/stores/timeline-store'

/** Advances the current frame at the scene fps while playing. */
export function usePlayback() {
  const playing = useTimelineStore((s) => s.playing)

  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    let acc = 0

    const tick = (now: number) => {
      const state = useTimelineStore.getState()
      acc += (now - last) / 1000
      last = now
      const frameTime = 1 / state.fps
      if (acc >= frameTime) {
        const steps = Math.floor(acc / frameTime)
        acc -= steps * frameTime
        const dir = state.reverse ? -1 : 1
        let next = state.current + dir * steps
        if (next > state.end || next < state.start) {
          if (state.loop) next = dir > 0 ? state.start : state.end
          else {
            state.pause()
            next = dir > 0 ? state.end : state.start
          }
        }
        useTimelineStore.setState({ current: next })
      }
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  // Stop playback when the timeline unmounts (leaving the animation workspace).
  useEffect(() => () => useTimelineStore.getState().pause(), [])
}
