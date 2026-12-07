/**
 * Verified, resumable downloads (models and installers from the ForMax CDN). No Electron imports,
 * so it runs under the unit tests as it is.
 *
 * A file is written to `<dest>.part`, resumed with a Range request when a part is already there,
 * hashed when complete and only then moved to `dest`. A wrong hash deletes the part and starts
 * again (the published files never change, so a mismatch means a corrupt download).
 */
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createSpeedMeter, etaSeconds, type TransferProgress } from '../../../shared/cdn/transfer'

export class ChecksumError extends Error {
  constructor(file: string) {
    super(`Checksum mismatch for ${path.basename(file)}`)
    this.name = 'ChecksumError'
  }
}

export class DiskSpaceError extends Error {
  constructor(
    readonly needed: number,
    readonly free: number,
  ) {
    super(`Not enough free disk space: ${needed} bytes needed, ${free} free`)
    this.name = 'DiskSpaceError'
  }
}

/** Nothing to retry: the server answered and said no (404, 403…). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`Download failed (${status}): ${url}`)
    this.name = 'HttpError'
  }
}

export const isAbort = (err: unknown): boolean => err instanceof Error && (err.name === 'AbortError' || (err as { code?: string }).code === 'ABORT_ERR')

/** SHA-256 of a file, as lowercase hex. */
export async function sha256File(file: string, signal?: AbortSignal): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file, { highWaterMark: 1 << 20 }), hash, { signal })
  return hash.digest('hex')
}

/** true when the file exists and has this hash (and size, when given). Never throws for a missing file. */
export async function verifyFile(file: string, expect: { sha256: string; size?: number }, signal?: AbortSignal): Promise<boolean> {
  const size = await sizeOf(file)
  if (size === null || (expect.size !== undefined && size !== expect.size)) return false
  return (await sha256File(file, signal)) === expect.sha256.toLowerCase()
}

async function sizeOf(file: string): Promise<number | null> {
  try {
    const st = await fsp.stat(file)
    return st.isFile() ? st.size : null
  } catch {
    return null
  }
}

/** Free bytes on the drive of `dir` (its nearest existing parent). null when the system cannot tell. */
export async function freeBytes(dir: string): Promise<number | null> {
  let current = path.resolve(dir)
  for (;;) {
    try {
      const st = await fsp.statfs(current)
      return Number(st.bavail) * Number(st.bsize)
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return null
      current = parent
    }
  }
}

/** Space kept free beyond the download itself, so the drive is never filled to the last byte. */
export const DISK_MARGIN = 512 * 1024 * 1024

/** Throws DiskSpaceError when `bytes` (plus a margin) do not fit on the drive of `dir`. */
export async function ensureFreeSpace(dir: string, bytes: number, margin = DISK_MARGIN): Promise<void> {
  const free = await freeBytes(dir)
  if (free !== null && free < bytes + margin) throw new DiskSpaceError(bytes + margin, free)
}

export interface DownloadOptions {
  url: string
  dest: string
  /** Expected hash; without it the file is only checked against `size`. */
  sha256?: string
  size?: number
  signal?: AbortSignal
  onProgress?: (p: TransferProgress) => void
  /** Full tries after a wrong hash or a network failure (default 3). */
  attempts?: number
  /** Milliseconds between tries after a network failure (default 1500). */
  retryDelayMs?: number
  /** Electron's `net.fetch` in the app (system proxy); the global fetch otherwise. */
  fetch?: typeof globalThis.fetch
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true })
  })

/** One pass: fetch what is missing of `<dest>.part` (resuming when possible). */
async function fetchPart(o: DownloadOptions, part: string): Promise<void> {
  const doFetch = o.fetch ?? globalThis.fetch
  let have = (await sizeOf(part)) ?? 0
  // A part larger than the file cannot be right; a complete one only needs verifying.
  if (o.size !== undefined && have > o.size) {
    await fsp.rm(part, { force: true })
    have = 0
  }
  if (o.size !== undefined && have === o.size && have > 0) return

  const res = await doFetch(o.url, { redirect: 'follow', ...(o.signal ? { signal: o.signal } : {}), ...(have > 0 ? { headers: { Range: `bytes=${have}-` } } : {}) })
  if (res.status === 416) {
    // The server has nothing after what we hold: the part is stale or already complete.
    await res.body?.cancel().catch(() => {})
    await fsp.rm(part, { force: true })
    throw new RetryNow()
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {})
    throw new HttpError(res.status, o.url)
  }
  // 206 = the server honoured the range; a plain 200 sends the whole file again.
  const resumed = res.status === 206 && have > 0
  if (!resumed) have = 0
  const total = o.size ?? (Number(res.headers.get('content-length')) || 0) + have
  const meter = createSpeedMeter()
  let session = 0
  let lastReport = 0
  const report = (force: boolean) => {
    const now = Date.now()
    if (!force && now - lastReport < 250) return
    lastReport = now
    const speed = meter.sample(session)
    o.onProgress?.({ received: have + session, total, bytesPerSecond: speed, etaSeconds: total ? etaSeconds(total - have - session, speed) : null })
  }
  report(true)
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      session += chunk.byteLength
      report(false)
      controller.enqueue(chunk)
    },
  })
  await pipeline(Readable.fromWeb(res.body.pipeThrough(counter) as never), createWriteStream(part, { flags: resumed ? 'a' : 'w' }), o.signal ? { signal: o.signal } : {})
  report(true)
}

/** Internal: try again at once without counting a failure. */
class RetryNow extends Error {}

/**
 * Downloads `url` to `dest`, resuming `<dest>.part` and verifying size and SHA-256 before the
 * file appears at `dest`. Cancelling (abort) keeps the part so the download can continue later.
 */
export async function downloadVerified(o: DownloadOptions): Promise<void> {
  const attempts = Math.max(1, o.attempts ?? 3)
  const part = `${o.dest}.part`
  await fsp.mkdir(path.dirname(o.dest), { recursive: true })
  let failures = 0
  let stale = 0
  for (;;) {
    o.signal?.throwIfAborted()
    try {
      await fetchPart(o, part)
      const size = await sizeOf(part)
      const sizeOk = size !== null && (o.size === undefined || size === o.size)
      const hashOk = sizeOk && (!o.sha256 || (await sha256File(part, o.signal)) === o.sha256.toLowerCase())
      if (!hashOk) {
        await fsp.rm(part, { force: true })
        throw new ChecksumError(o.dest)
      }
      await fsp.rm(o.dest, { force: true })
      await fsp.rename(part, o.dest)
      return
    } catch (err) {
      if (isAbort(err) || o.signal?.aborted) throw err
      if (err instanceof RetryNow && ++stale <= 2) continue
      // The server refused: trying again changes nothing (5xx and 429 may be temporary).
      if (err instanceof HttpError && err.status < 500 && err.status !== 429 && err.status !== 408) throw err
      if (++failures >= attempts) throw err
      if (!(err instanceof ChecksumError)) await wait(o.retryDelayMs ?? 1500, o.signal)
    }
  }
}
