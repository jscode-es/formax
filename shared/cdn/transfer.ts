/** Download progress shown to the user, and the speed/time-left estimate behind it. Pure TS. */
export interface TransferProgress {
  /** File being downloaded (its path in the manifest), when there are several. */
  file?: string
  received: number
  total: number
  bytesPerSecond: number
  /** null while there is not enough data to estimate. */
  etaSeconds: number | null
}

const WINDOW_MS = 5000

/** Speed over the last few seconds (a plain average since the start hides stalls and bursts). */
export function createSpeedMeter(now: () => number = Date.now) {
  const samples: { t: number; bytes: number }[] = []
  return {
    /** `received` = bytes downloaded so far in this session (not counting what was already on disk). */
    sample(received: number): number {
      const t = now()
      samples.push({ t, bytes: received })
      while (samples.length > 2 && t - samples[0]!.t > WINDOW_MS) samples.shift()
      const first = samples[0]!
      const dt = (t - first.t) / 1000
      return dt > 0 ? Math.max(0, (received - first.bytes) / dt) : 0
    },
  }
}

export function etaSeconds(remainingBytes: number, bytesPerSecond: number): number | null {
  if (remainingBytes <= 0) return 0
  return bytesPerSecond > 0 ? Math.ceil(remainingBytes / bytesPerSecond) : null
}

/** "1.2 GB", "340 MB", "12 KB" (decimal units, like file managers and browsers show downloads). */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 1 : 2)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`
  return `${bytes} B`
}

/** "45 s", "12 min", "1 h 05 min". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`
  const min = Math.round(seconds / 60)
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}
