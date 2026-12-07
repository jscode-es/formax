/** Live system usage for Settings › Performance (one sample per second). Pure types and helpers. */
export interface SystemStats {
  /** Sample time (ms since epoch). */
  t: number
  /** Whole-system processor use, 0..100. */
  cpuPercent: number
  ram: { usedMb: number; totalMb: number; /** ForMax's own processes (main, windows, workers). */ appMb: number }
  /** First NVIDIA GPU (nvidia-smi); null when there is none or it cannot be read. */
  gpu: { name: string; percent: number; vramUsedMb: number; vramTotalMb: number; tempC: number | null } | null
  /** Throughput of all disks; null where the system does not expose it (macOS for now). */
  disk: { readBps: number; writeBps: number } | null
  /** Space on the drive that holds the AI models. */
  diskSpace: { freeMb: number; totalMb: number } | null
}

/** Use of the CPU between two `os.cpus()` readings, 0..100. */
export function cpuPercent(prev: readonly { times: Record<string, number> }[], next: readonly { times: Record<string, number> }[]): number {
  let idle = 0
  let total = 0
  for (let i = 0; i < Math.min(prev.length, next.length); i++) {
    const a = prev[i]!.times
    const b = next[i]!.times
    for (const k of Object.keys(b)) total += (b[k] ?? 0) - (a[k] ?? 0)
    idle += (b.idle ?? 0) - (a.idle ?? 0)
  }
  return total > 0 ? Math.min(100, Math.max(0, (1 - idle / total) * 100)) : 0
}

/** One line of `nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits`. */
export function parseNvidiaSmi(line: string): SystemStats['gpu'] {
  const cols = line.split(',').map((s) => s.trim())
  if (cols.length < 4 || !cols[0]) return null
  const num = (s: string | undefined) => (s && /^\d+(\.\d+)?$/.test(s) ? Number(s) : null)
  const percent = num(cols[1])
  const used = num(cols[2])
  const total = num(cols[3])
  if (percent === null || used === null || total === null) return null
  return { name: cols[0], percent, vramUsedMb: used, vramTotalMb: total, tempC: num(cols[4]) }
}

/** Sectors read and written by whole disks in /proc/diskstats (partitions and virtual devices skipped). */
export function parseDiskstats(text: string): { read: number; written: number } {
  let read = 0
  let written = 0
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/)
    const name = f[2]
    if (f.length < 10 || !name) continue
    if (/^(loop|ram|zram|dm-|md)/.test(name) || /^(sd[a-z]+|hd[a-z]+|vd[a-z]+|xvd[a-z]+)\d+$/.test(name) || /^(nvme\d+n\d+|mmcblk\d+)p\d+$/.test(name)) continue
    read += Number(f[5]) || 0
    written += Number(f[9]) || 0
  }
  // /proc/diskstats always counts 512-byte sectors.
  return { read: read * 512, written: written * 512 }
}
