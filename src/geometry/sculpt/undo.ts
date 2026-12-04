/**
 * Sculpt undo by sparse diffs (ADR 0008): per stroke, each vertex's previous position, mask and colour are stored
 * the first time it changes. The budget is in bytes, not steps; the oldest strokes are dropped.
 */

/** Floats kept per vertex: position (3), mask (1), colour (3). */
const S = 7

interface StrokeRecord {
  verts: Uint32Array
  values: Float32Array
}

export class SculptUndo {
  private readonly stamp: Uint32Array
  private strokeId = 0
  private verts = new Uint32Array(1024)
  private values = new Float32Array(1024 * S)
  private size = 0
  private readonly done: StrokeRecord[] = []
  private readonly undone: StrokeRecord[] = []
  private bytes = 0
  private readonly budgetBytes: number

  constructor(vertexCount: number, budgetBytes = 256 * 1024 * 1024) {
    this.stamp = new Uint32Array(vertexCount)
    this.budgetBytes = budgetBytes
  }

  beginStroke(): void {
    this.strokeId++
    this.size = 0
  }

  /** Records the current position, mask and colour of each vertex not yet recorded in this stroke. */
  touch(positions: Float32Array, mask: Float32Array, verts: ArrayLike<number>, count = verts.length, colors?: Float32Array): void {
    for (let i = 0; i < count; i++) {
      const v = verts[i]!
      if (this.stamp[v] === this.strokeId) continue
      this.stamp[v] = this.strokeId
      if (this.size === this.verts.length) this.grow()
      this.verts[this.size] = v
      const o = this.size * S
      this.values[o] = positions[v * 3]!
      this.values[o + 1] = positions[v * 3 + 1]!
      this.values[o + 2] = positions[v * 3 + 2]!
      this.values[o + 3] = mask[v]!
      this.values[o + 4] = colors ? colors[v * 3]! : 1
      this.values[o + 5] = colors ? colors[v * 3 + 1]! : 1
      this.values[o + 6] = colors ? colors[v * 3 + 2]! : 1
      this.size++
    }
  }

  private grow(): void {
    const verts = new Uint32Array(this.verts.length * 2)
    verts.set(this.verts)
    const values = new Float32Array(this.values.length * 2)
    values.set(this.values)
    this.verts = verts
    this.values = values
  }

  endStroke(): void {
    if (!this.size) return
    const record = { verts: this.verts.slice(0, this.size), values: this.values.slice(0, this.size * S) }
    this.done.push(record)
    this.undone.length = 0
    this.bytes += recordBytes(record)
    while (this.bytes > this.budgetBytes && this.done.length > 1) this.bytes -= recordBytes(this.done.shift()!)
    this.size = 0
  }

  /** Swaps the stored values with the current ones; returns the touched vertices. */
  private swap(positions: Float32Array, mask: Float32Array, record: StrokeRecord, colors?: Float32Array): Uint32Array {
    const { verts, values } = record
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]!
      const o = i * S
      for (let a = 0; a < 3; a++) {
        const tmp = positions[v * 3 + a]!
        positions[v * 3 + a] = values[o + a]!
        values[o + a] = tmp
      }
      const m = mask[v]!
      mask[v] = values[o + 3]!
      values[o + 3] = m
      if (colors) {
        for (let a = 0; a < 3; a++) {
          const tmp = colors[v * 3 + a]!
          colors[v * 3 + a] = values[o + 4 + a]!
          values[o + 4 + a] = tmp
        }
      }
    }
    return verts
  }

  undo(positions: Float32Array, mask: Float32Array, colors?: Float32Array): Uint32Array | null {
    const record = this.done.pop()
    if (!record) return null
    this.bytes -= recordBytes(record)
    this.undone.push(record)
    return this.swap(positions, mask, record, colors)
  }

  redo(positions: Float32Array, mask: Float32Array, colors?: Float32Array): Uint32Array | null {
    const record = this.undone.pop()
    if (!record) return null
    this.done.push(record)
    this.bytes += recordBytes(record)
    return this.swap(positions, mask, record, colors)
  }

  /** Forgets every stroke (after a step that went straight to the document history). */
  clear(): void {
    this.done.length = 0
    this.undone.length = 0
    this.bytes = 0
  }

  get canUndo(): boolean {
    return this.done.length > 0
  }

  get usedBytes(): number {
    return this.bytes
  }

  get strokes(): number {
    return this.done.length
  }
}

const recordBytes = (r: StrokeRecord) => r.verts.byteLength + r.values.byteLength
