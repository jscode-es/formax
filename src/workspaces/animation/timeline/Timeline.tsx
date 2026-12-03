'use client'

import { TimelineCanvas } from './TimelineCanvas'
import { TimelineToolbar } from './TimelineToolbar'
import { usePlayback } from './use-playback'
import { useTimelineShortcuts } from './use-timeline-shortcuts'

/** Animation timeline (bottom panel of the animation workspace). */
export function Timeline() {
  usePlayback()
  useTimelineShortcuts()

  return (
    <div className="timeline">
      <TimelineToolbar />
      <TimelineCanvas />
    </div>
  )
}
