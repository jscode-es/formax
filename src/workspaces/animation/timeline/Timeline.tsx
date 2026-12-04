'use client'

import { useTimelineStore } from '@/stores/timeline-store'
import { CurveEditor } from './CurveEditor'
import { TimelineCanvas } from './TimelineCanvas'
import { TimelineToolbar } from './TimelineToolbar'
import { usePlayback } from './use-playback'
import { useTimelineShortcuts } from './use-timeline-shortcuts'

/** Animation timeline (bottom panel of the animation workspace). */
export function Timeline() {
  usePlayback()
  useTimelineShortcuts()

  const view = useTimelineStore((s) => s.view)
  return (
    <div className="timeline">
      <TimelineToolbar />
      {view === 'curves' ? <CurveEditor /> : <TimelineCanvas />}
    </div>
  )
}
