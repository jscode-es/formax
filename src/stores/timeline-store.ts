import { create } from 'zustand'

export const FPS_OPTIONS = [12, 24, 25, 30, 48, 50, 60] as const

interface TimelineState {
  current: number
  start: number
  end: number
  fps: number
  playing: boolean
  /** Play backwards when true. */
  reverse: boolean
  loop: boolean
  autoKey: boolean
  /** Sorted, unique frame numbers that hold a keyframe (selected object). */
  keyframes: number[]

  setCurrent: (frame: number) => void
  setRange: (start: number, end: number) => void
  setFps: (fps: number) => void
  play: (reverse?: boolean) => void
  pause: () => void
  togglePlay: () => void
  step: (delta: number) => void
  jumpToStart: () => void
  jumpToEnd: () => void
  jumpToKeyframe: (direction: 1 | -1) => void
  toggleKeyframe: (frame?: number) => void
  toggleLoop: () => void
  toggleAutoKey: () => void
}

const clampFrame = (f: number) => Math.max(0, Math.round(f))

export const useTimelineStore = create<TimelineState>((set, get) => ({
  current: 1,
  start: 1,
  end: 250,
  fps: 24,
  playing: false,
  reverse: false,
  loop: true,
  autoKey: false,
  keyframes: [],

  setCurrent: (frame) => set({ current: clampFrame(frame) }),
  setRange: (start, end) => {
    const s = clampFrame(start)
    const e = Math.max(s + 1, clampFrame(end))
    set({ start: s, end: e })
  },
  setFps: (fps) => set({ fps }),
  play: (reverse = false) => set({ playing: true, reverse }),
  pause: () => set({ playing: false }),
  togglePlay: () => set((s) => ({ playing: !s.playing, reverse: false })),
  step: (delta) => set((s) => ({ current: clampFrame(s.current + delta), playing: false })),
  jumpToStart: () => set((s) => ({ current: s.start })),
  jumpToEnd: () => set((s) => ({ current: s.end })),
  jumpToKeyframe: (direction) => {
    const { keyframes, current } = get()
    const target = direction > 0 ? keyframes.find((k) => k > current) : [...keyframes].reverse().find((k) => k < current)
    if (target !== undefined) set({ current: target })
  },
  toggleKeyframe: (frame) => {
    const f = clampFrame(frame ?? get().current)
    set((s) => ({
      keyframes: s.keyframes.includes(f) ? s.keyframes.filter((k) => k !== f) : [...s.keyframes, f].sort((a, b) => a - b),
    }))
  },
  toggleLoop: () => set((s) => ({ loop: !s.loop })),
  toggleAutoKey: () => set((s) => ({ autoKey: !s.autoKey })),
}))
