import { create } from 'zustand'
import type { AnimProperty, Vec3 } from '@/core/animation/animation'

export type Pose = Map<string, Partial<Record<AnimProperty, Vec3>>>

/** Pose of the animated nodes at the timeline's current frame (computed by lib/animation). */
export const useAnimationStore = create<{ pose: Pose }>(() => ({ pose: new Map() }))
