import { createWebmMuxer, type WebmCodec } from '@/core/video/webm-muxer'

export interface FrameVideoEncoder {
  /** Encodes what the canvas shows now as frame `index` (0, 1, 2…). */
  addFrame(canvas: HTMLCanvasElement, index: number): Promise<void>
  /** Flushes the encoder and returns the WebM file. */
  finish(): Promise<Blob>
  /** Releases the encoder without a file (cancelled render). */
  close(): void
}

const CODECS: readonly { webcodecs: string; webm: WebmCodec }[] = [
  { webcodecs: 'vp09.00.10.08', webm: 'V_VP9' },
  { webcodecs: 'vp8', webm: 'V_VP8' },
]

/**
 * Frame-by-frame WebM encoder (ADR 0016): WebCodecs `VideoEncoder` + our WebM muxer. Each frame
 * gets its exact timestamp (index / fps), however long it took to render, so a path-traced
 * turntable plays at the right speed. Null when WebCodecs or VP8/VP9 encoding is unavailable.
 */
export async function createFrameVideoEncoder(width: number, height: number, fps: number): Promise<FrameVideoEncoder | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null
  const bitrate = Math.min(40e6, width * height * 8)
  let chosen: { config: VideoEncoderConfig; webm: WebmCodec } | null = null
  for (const c of CODECS) {
    const config: VideoEncoderConfig = { codec: c.webcodecs, width, height, bitrate, framerate: fps }
    const support = await VideoEncoder.isConfigSupported(config).catch(() => null)
    if (support?.supported) {
      chosen = { config, webm: c.webm }
      break
    }
  }
  if (!chosen) return null

  const muxer = createWebmMuxer({ width, height, codec: chosen.webm, fps })
  let failure: unknown = null
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      muxer.addFrame(data, chunk.timestamp / 1000, chunk.type === 'key')
    },
    error: (e) => (failure = e),
  })
  encoder.configure(chosen.config)
  const frameUs = 1e6 / fps

  return {
    async addFrame(canvas, index) {
      if (failure) throw failure
      // Keep the queue short: frames hold GPU memory until encoded.
      while (encoder.encodeQueueSize > 4) await new Promise((r) => encoder.addEventListener('dequeue', r, { once: true }))
      const frame = new VideoFrame(canvas, { timestamp: Math.round(index * frameUs), duration: Math.round(frameUs) })
      try {
        encoder.encode(frame, { keyFrame: index % fps === 0 })
      } finally {
        frame.close()
      }
    },
    async finish() {
      await encoder.flush()
      encoder.close()
      if (failure) throw failure
      return new Blob([muxer.finish() as Uint8Array<ArrayBuffer>], { type: 'video/webm' })
    },
    close() {
      if (encoder.state !== 'closed') encoder.close()
    },
  }
}
