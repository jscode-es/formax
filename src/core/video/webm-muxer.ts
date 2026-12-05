/**
 * Minimal WebM muxer (ADR 0016): one video track of already-encoded VP8/VP9 frames → a .webm file
 * in memory. Pure TypeScript, no DOM: frames come from WebCodecs (`VideoEncoder`) with their own
 * timestamps, so a slow render (path tracing) still plays at the right speed, unlike MediaRecorder,
 * which stamps frames with wall-clock time.
 *
 * Layout: EBML header · Segment { Info (with Duration) · Tracks · Cluster… · Cues }. A new cluster
 * starts at every keyframe (and at least every 30 s, the range of a block's 16-bit offset). Cues
 * point at each cluster so players can seek.
 */

export type WebmCodec = 'V_VP9' | 'V_VP8'

export interface WebmOptions {
  width: number
  height: number
  codec: WebmCodec
  /** Frames per second, written as the track's default frame duration. */
  fps?: number
  /** Written as MuxingApp / WritingApp. */
  app?: string
}

export interface WebmMuxer {
  /** Adds one encoded frame; timestamps in milliseconds, in increasing order. */
  addFrame(data: Uint8Array, timestampMs: number, keyframe: boolean): void
  /** Builds the file. `durationMs` defaults to the last timestamp plus one frame. */
  finish(durationMs?: number): Uint8Array
}

// Element IDs (Matroska / WebM).
const ID = {
  EBML: 0x1a45dfa3, EBMLVersion: 0x4286, EBMLReadVersion: 0x42f7, EBMLMaxIDLength: 0x42f2, EBMLMaxSizeLength: 0x42f3,
  DocType: 0x4282, DocTypeVersion: 0x4287, DocTypeReadVersion: 0x4285,
  Segment: 0x18538067, Info: 0x1549a966, TimestampScale: 0x2ad7b1, Duration: 0x4489, MuxingApp: 0x4d80, WritingApp: 0x5741,
  Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, TrackUID: 0x73c5, TrackType: 0x83, FlagLacing: 0x9c,
  CodecID: 0x86, DefaultDuration: 0x23e383, Video: 0xe0, PixelWidth: 0xb0, PixelHeight: 0xba,
  Cluster: 0x1f43b675, Timestamp: 0xe7, SimpleBlock: 0xa3,
  Cues: 0x1c53bb6b, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7, CueClusterPosition: 0xf1,
} as const

type Bytes = Uint8Array

function concat(parts: readonly Bytes[]): Bytes {
  let n = 0
  for (const p of parts) n += p.length
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function idBytes(id: number): Bytes {
  const out: number[] = []
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v & 0xff)
  return Uint8Array.from(out)
}

/** EBML variable-length size (1–8 bytes). */
export function vint(n: number): Bytes {
  for (let len = 1; len <= 8; len++) {
    // All-ones is reserved ("unknown size"), so the largest value of each length is 2^(7·len) − 2.
    if (n < 2 ** (7 * len) - 1) {
      const out = new Uint8Array(len)
      let v = n
      for (let i = len - 1; i >= 0; i--) {
        out[i] = v % 256
        v = Math.floor(v / 256)
      }
      out[0]! |= 1 << (8 - len)
      return out
    }
  }
  throw new RangeError('EBML size too large')
}

function uint(n: number): Bytes {
  const out: number[] = []
  let v = Math.max(0, Math.round(n))
  do {
    out.unshift(v % 256)
    v = Math.floor(v / 256)
  } while (v > 0)
  return Uint8Array.from(out)
}

function float64(n: number): Bytes {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setFloat64(0, n)
  return out
}

const text = (s: string): Bytes => new TextEncoder().encode(s)

function el(id: number, data: Bytes | readonly Bytes[]): Bytes {
  const body = data instanceof Uint8Array ? data : concat(data)
  return concat([idBytes(id), vint(body.length), body])
}

const elUint = (id: number, n: number) => el(id, uint(n))

interface Cluster {
  timestamp: number
  blocks: Bytes[]
}

export function createWebmMuxer(options: WebmOptions): WebmMuxer {
  const clusters: Cluster[] = []
  let last = -Infinity
  let current: Cluster | null = null

  return {
    addFrame(data, timestampMs, keyframe) {
      const t = Math.max(0, Math.round(timestampMs))
      if (t < last) throw new RangeError('WebM frames must be added in timestamp order')
      if (!current && !keyframe) throw new Error('the first WebM frame must be a keyframe')
      last = t
      // A block stores its time as a signed 16-bit offset from its cluster.
      if (!current || keyframe || t - current.timestamp > 30_000) {
        current = { timestamp: t, blocks: [] }
        clusters.push(current)
      }
      const header = new Uint8Array(4)
      header[0] = 0x81 // track number 1 as a 1-byte vint
      new DataView(header.buffer).setInt16(1, t - current.timestamp)
      header[3] = keyframe ? 0x80 : 0x00
      current.blocks.push(el(ID.SimpleBlock, [header, data]))
    },

    finish(durationMs) {
      const frameMs = 1000 / (options.fps ?? 30)
      const duration = durationMs ?? (clusters.length ? last + frameMs : 0)
      const app = text(options.app ?? 'ForMax')

      const header = el(ID.EBML, [
        elUint(ID.EBMLVersion, 1), elUint(ID.EBMLReadVersion, 1), elUint(ID.EBMLMaxIDLength, 4), elUint(ID.EBMLMaxSizeLength, 8),
        el(ID.DocType, text('webm')), elUint(ID.DocTypeVersion, 4), elUint(ID.DocTypeReadVersion, 2),
      ])
      const info = el(ID.Info, [elUint(ID.TimestampScale, 1_000_000), el(ID.Duration, float64(duration)), el(ID.MuxingApp, app), el(ID.WritingApp, app)])
      const tracks = el(ID.Tracks, [
        el(ID.TrackEntry, [
          elUint(ID.TrackNumber, 1), elUint(ID.TrackUID, 1), elUint(ID.TrackType, 1), elUint(ID.FlagLacing, 0),
          el(ID.CodecID, text(options.codec)),
          elUint(ID.DefaultDuration, Math.round(frameMs * 1e6)),
          el(ID.Video, [elUint(ID.PixelWidth, options.width), elUint(ID.PixelHeight, options.height)]),
        ]),
      ])

      // Cluster positions are relative to the start of the Segment's data.
      const clusterBytes: Bytes[] = []
      const cues: Bytes[] = []
      let offset = info.length + tracks.length
      for (const c of clusters) {
        const bytes = el(ID.Cluster, [elUint(ID.Timestamp, c.timestamp), ...c.blocks])
        cues.push(el(ID.CuePoint, [elUint(ID.CueTime, c.timestamp), el(ID.CueTrackPositions, [elUint(ID.CueTrack, 1), elUint(ID.CueClusterPosition, offset)])]))
        clusterBytes.push(bytes)
        offset += bytes.length
      }
      const segment = el(ID.Segment, [info, tracks, ...clusterBytes, ...(cues.length ? [el(ID.Cues, cues)] : [])])
      return concat([header, segment])
    },
  }
}
