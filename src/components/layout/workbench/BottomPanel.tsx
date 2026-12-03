'use client'

import { Timeline } from '@/workspaces/animation/timeline/Timeline'

/** Bottom panel, only mounted in workspaces that declare one (animation → timeline). */
export function BottomPanel({ kind }: { kind: 'timeline' }) {
  return <section className="bottom-panel">{kind === 'timeline' && <Timeline />}</section>
}
