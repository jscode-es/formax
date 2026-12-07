import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cpuPercent, parseDiskstats, parseNvidiaSmi, type SystemStats } from '../../../shared/system/stats'

/**
 * Live system usage for Settings › Performance. The renderer asks every second while the section
 * is on screen; the sampling processes (nvidia-smi, the Windows disk counters) only run while it
 * keeps asking and stop a few seconds after it stops, so the monitor costs nothing otherwise.
 */
const IDLE_STOP_MS = 5000

let lastAsk = 0
let stopTimer: ReturnType<typeof setInterval> | null = null
let prevCpus = os.cpus()
let gpu: SystemStats['gpu'] = null
let disk: SystemStats['disk'] = null
let gpuProc: ChildProcess | null = null
let diskProc: ChildProcess | null = null
let linuxPrev: { t: number; read: number; written: number } | null = null

/** Runs `cmd` and calls `onLine` with each line it prints; restarts nothing on exit (the next ask does). */
function streamLines(cmd: string, args: string[], onLine: (line: string) => void): ChildProcess | null {
  try {
    const child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let buf = ''
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      buf += chunk
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (line) onLine(line)
      }
    })
    child.on('error', () => {})
    return child
  } catch {
    return null
  }
}

function startSamplers(): void {
  if (!gpuProc || gpuProc.exitCode !== null) {
    gpuProc = streamLines('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits', '-l', '1'], (line) => {
      // Several GPUs print one line each per second: the first one is the one shown.
      const g = parseNvidiaSmi(line)
      if (g && (!gpu || gpu.name === g.name)) gpu = g
    })
    gpuProc?.on('exit', () => (gpu = null))
  }
  if (process.platform === 'win32' && (!diskProc || diskProc.exitCode !== null)) {
    const script =
      "$ErrorActionPreference='SilentlyContinue'; while ($true) { $d = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter \"Name='_Total'\"; " +
      "if ($d) { [Console]::Out.WriteLine(\"$($d.DiskReadBytesPersec),$($d.DiskWriteBytesPersec)\") }; Start-Sleep -Milliseconds 1000 }"
    diskProc = streamLines('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], (line) => {
      const [r, w] = line.split(',').map(Number)
      if (Number.isFinite(r) && Number.isFinite(w)) disk = { readBps: r!, writeBps: w! }
    })
  }
  stopTimer ??= setInterval(() => {
    if (Date.now() - lastAsk > IDLE_STOP_MS) stopMonitor()
  }, 1000)
}

export function stopMonitor(): void {
  gpuProc?.kill()
  diskProc?.kill()
  gpuProc = diskProc = null
  gpu = disk = null
  linuxPrev = null
  if (stopTimer) clearInterval(stopTimer)
  stopTimer = null
}

async function linuxDisk(): Promise<SystemStats['disk']> {
  try {
    const now = { t: Date.now(), ...parseDiskstats(await fsp.readFile('/proc/diskstats', 'utf8')) }
    const prev = linuxPrev
    linuxPrev = now
    if (!prev || now.t <= prev.t) return null
    const s = (now.t - prev.t) / 1000
    return { readBps: Math.max(0, (now.read - prev.read) / s), writeBps: Math.max(0, (now.written - prev.written) / s) }
  } catch {
    return null
  }
}

async function diskSpace(): Promise<SystemStats['diskSpace']> {
  try {
    const s = await fsp.statfs(path.join(app.getPath('userData')))
    return { freeMb: Math.round((s.bavail * s.bsize) / 1048576), totalMb: Math.round((s.blocks * s.bsize) / 1048576) }
  } catch {
    return null
  }
}

/** One sample. The first call starts the samplers, so GPU and disk appear from the next one. */
export async function systemStats(): Promise<SystemStats> {
  lastAsk = Date.now()
  startSamplers()
  const cpus = os.cpus()
  const cpu = cpuPercent(prevCpus, cpus)
  prevCpus = cpus
  const appKb = app.getAppMetrics().reduce((sum, m) => sum + (m.memory?.workingSetSize ?? 0), 0)
  return {
    t: Date.now(),
    cpuPercent: Math.round(cpu * 10) / 10,
    ram: { usedMb: Math.round((os.totalmem() - os.freemem()) / 1048576), totalMb: Math.round(os.totalmem() / 1048576), appMb: Math.round(appKb / 1024) },
    gpu,
    disk: process.platform === 'linux' ? await linuxDisk() : disk,
    diskSpace: await diskSpace(),
  }
}
