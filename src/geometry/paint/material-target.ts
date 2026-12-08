/**
 * Whole-material painting (B8.5): one brush paints the colour channel and, with the same coverage,
 * the material's other channels (roughness, metallic) with their own values. The colour target
 * (a layer stack) is what the viewport shows and raycasts; the companions are plain sessions
 * written to the material on commit. Undo goes stroke by stroke over every target a stroke
 * touched. Pure TS.
 */
import type { DabParams, DirtyRect, PaintHit, PaintTarget } from './paint-session'
import type { PaintFill } from './paint-fill'

export interface UndoableTarget extends PaintTarget {
  readonly canUndo: boolean
  readonly canRedo: boolean
  undo(): DirtyRect | null
  redo(): DirtyRect | null
}

export interface Companion {
  target: UndoableTarget
  /** RGB the companion is painted with right now (a grey value for scalar channels). */
  color: () => [number, number, number]
}

export class MaterialTarget implements PaintTarget {
  private undoOrder: UndoableTarget[][] = []
  private redoOrder: UndoableTarget[][] = []
  private stroke: Set<UndoableTarget> | null = null

  /** `paintCompanions`: false while the colour brush works on something else (a layer mask). */
  constructor(
    readonly primary: UndoableTarget,
    readonly companions: Companion[],
    private readonly paintCompanions: () => boolean = () => true,
  ) {}

  get width(): number {
    return this.primary.width
  }

  get height(): number {
    return this.primary.height
  }

  get display(): Uint8ClampedArray {
    return this.primary.display
  }

  raycast(origin: [number, number, number], dir: [number, number, number]): PaintHit | null {
    return this.primary.raycast(origin, dir)
  }

  sampleUv(u: number, v: number): [number, number, number] {
    return this.primary.sampleUv(u, v)
  }

  private targets(): UndoableTarget[] {
    return this.paintCompanions() ? [this.primary, ...this.companions.map((c) => c.target)] : [this.primary]
  }

  beginStroke(): void {
    this.stroke = new Set()
    for (const t of this.targets()) t.beginStroke()
  }

  dab(p: DabParams): DirtyRect | null {
    if (!this.stroke) this.beginStroke()
    const rect = this.primary.dab(p)
    if (rect) this.stroke!.add(this.primary)
    if (this.paintCompanions()) {
      // Same coverage (tip, mask, falloff, erase); a pattern only changes the colour channel.
      const { fill: _fill, ...shape } = p
      for (const c of this.companions) if (c.target.dab({ ...shape, color: c.color() })) this.stroke!.add(c.target)
    }
    return rect
  }

  endStroke(): boolean {
    const touched: UndoableTarget[] = []
    for (const t of this.targets()) if (t.endStroke() !== false && this.stroke?.has(t)) touched.push(t)
    this.stroke = null
    if (!touched.length) return false
    this.undoOrder.push(touched)
    this.redoOrder = []
    return true
  }

  fill(color: [number, number, number], opacity = 1, pattern?: PaintFill): DirtyRect | null {
    const rect = this.primary.fill(color, opacity, pattern)
    const touched: UndoableTarget[] = rect ? [this.primary] : []
    if (this.paintCompanions()) for (const c of this.companions) if (c.target.fill(c.color(), opacity)) touched.push(c.target)
    if (touched.length) {
      this.undoOrder.push(touched)
      this.redoOrder = []
    }
    return rect
  }

  get canUndo(): boolean {
    return this.undoOrder.length > 0
  }

  get canRedo(): boolean {
    return this.redoOrder.length > 0
  }

  /** Undoes the last stroke on every target it touched; the rect is the colour target's. */
  undo(): DirtyRect | null {
    const step = this.undoOrder.pop()
    if (!step) return null
    this.redoOrder.push(step)
    let rect: DirtyRect | null = null
    for (const t of step) {
      const r = t.undo()
      if (t === this.primary) rect = r
    }
    return rect ?? { x0: 0, y0: 0, x1: 0, y1: 0 }
  }

  redo(): DirtyRect | null {
    const step = this.redoOrder.pop()
    if (!step) return null
    this.undoOrder.push(step)
    let rect: DirtyRect | null = null
    for (const t of step) {
      const r = t.redo()
      if (t === this.primary) rect = r
    }
    return rect ?? { x0: 0, y0: 0, x1: 0, y1: 0 }
  }
}
