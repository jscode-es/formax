import { describe, expect, it } from 'vitest'
import { createWebmMuxer, vint } from '@/core/video/webm-muxer'

interface Node {
  id: number
  start: number
  dataStart: number
  size: number
  children?: Node[]
}

const MASTER = new Set([0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0, 0x1f43b675, 0x1c53bb6b, 0xbb, 0xb7])

function readVint(b: Uint8Array, o: number, keepMarker: boolean): { value: number; length: number } {
  const first = b[o]!
  let length = 1
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++
  let value = keepMarker ? first : first & (0xff >> length)
  for (let i = 1; i < length; i++) value = value * 256 + b[o + i]!
  return { value, length }
}

function parse(b: Uint8Array, start: number, end: number): Node[] {
  const out: Node[] = []
  let o = start
  while (o < end) {
    const id = readVint(b, o, true)
    const size = readVint(b, o + id.length, false)
    const dataStart = o + id.length + size.length
    const node: Node = { id: id.value, start: o, dataStart, size: size.value }
    if (MASTER.has(id.value)) node.children = parse(b, dataStart, dataStart + size.value)
    out.push(node)
    o = dataStart + size.value
  }
  expect(o).toBe(end)
  return out
}

const uintAt = (b: Uint8Array, n: Node) => {
  let v = 0
  for (let i = 0; i < n.size; i++) v = v * 256 + b[n.dataStart + i]!
  return v
}
const child = (n: Node, id: number) => n.children!.find((c) => c.id === id)!
const children = (n: Node, id: number) => n.children!.filter((c) => c.id === id)

describe('webm muxer', () => {
  it('encodes EBML sizes as variable-length integers', () => {
    expect([...vint(0)]).toEqual([0x80])
    expect([...vint(126)]).toEqual([0xfe])
    expect([...vint(127)]).toEqual([0x40, 0x7f]) // 0xff alone would mean "unknown size"
    expect([...vint(1000)]).toEqual([0x43, 0xe8])
  })

  it('writes a well-formed file with clusters at keyframes, durations and cues', () => {
    const fps = 30
    const m = createWebmMuxer({ width: 640, height: 360, codec: 'V_VP9', fps })
    for (let i = 0; i < 70; i++) m.addFrame(new Uint8Array([i, i, i]), (i * 1000) / fps, i % 30 === 0)
    const file = m.finish()

    const top = parse(file, 0, file.length)
    expect(top.map((n) => n.id)).toEqual([0x1a45dfa3, 0x18538067])
    const docType = child(top[0]!, 0x4282)
    expect(new TextDecoder().decode(file.subarray(docType.dataStart, docType.dataStart + docType.size))).toBe('webm')

    const segment = top[1]!
    const info = child(segment, 0x1549a966)
    const duration = child(info, 0x4489)
    expect(new DataView(file.buffer, duration.dataStart, 8).getFloat64(0)).toBeCloseTo((70 * 1000) / fps, 6)

    const track = child(child(segment, 0x1654ae6b), 0xae)
    const codec = child(track, 0x86)
    expect(new TextDecoder().decode(file.subarray(codec.dataStart, codec.dataStart + codec.size))).toBe('V_VP9')
    const video = child(track, 0xe0)
    expect(uintAt(file, child(video, 0xb0))).toBe(640)
    expect(uintAt(file, child(video, 0xba))).toBe(360)

    const clusters = children(segment, 0x1f43b675)
    expect(clusters).toHaveLength(3) // keyframes at 0, 30 and 60
    expect(clusters.map((c) => uintAt(file, child(c, 0xe7)))).toEqual([0, 1000, 2000])
    const blocks = clusters.flatMap((c) => children(c, 0xa3))
    expect(blocks).toHaveLength(70)
    // First block of each cluster: track 1, offset 0, keyframe flag; payload intact.
    const b0 = children(clusters[1]!, 0xa3)[0]!
    expect([...file.subarray(b0.dataStart, b0.dataStart + b0.size)]).toEqual([0x81, 0, 0, 0x80, 30, 30, 30])
    const b1 = children(clusters[1]!, 0xa3)[1]!
    expect(new DataView(file.buffer, b1.dataStart + 1, 2).getInt16(0)).toBe(33) // 1033 ms − 1000 ms
    expect(file[b1.dataStart + 3]).toBe(0)

    // Each cue points at its cluster, relative to the segment's data.
    const cues = children(child(segment, 0x1c53bb6b), 0xbb)
    expect(cues).toHaveLength(3)
    cues.forEach((cue, i) => {
      const pos = uintAt(file, child(child(cue, 0xb7), 0xf1))
      expect(segment.dataStart + pos).toBe(clusters[i]!.start)
    })
  })

  it('rejects a first frame that is not a keyframe and frames out of order', () => {
    const m = createWebmMuxer({ width: 2, height: 2, codec: 'V_VP8' })
    expect(() => m.addFrame(new Uint8Array(1), 0, false)).toThrow()
    m.addFrame(new Uint8Array(1), 100, true)
    expect(() => m.addFrame(new Uint8Array(1), 50, false)).toThrow()
  })
})
