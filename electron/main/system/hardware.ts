import { app } from 'electron'
import { execFile } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { GpuInfo, GpuVendor, HardwareProfile } from '../../../shared/types/system'

/**
 * Detects the user's hardware on any OS. Every probe is optional and time-boxed:
 * a missing tool or an unknown value never breaks the app, it just reports null.
 */
const VENDOR_IDS: Record<number, GpuVendor> = { 0x10de: 'nvidia', 0x1002: 'amd', 0x1022: 'amd', 0x8086: 'intel', 0x106b: 'apple' }

function exec(cmd: string, args: string[], timeout = 5000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout) => resolve(err ? null : stdout))
  })
}

/** NVIDIA: exact VRAM and compute capability (driver ≥ 510). */
async function nvidiaGpus(): Promise<GpuInfo[]> {
  const out = await exec('nvidia-smi', ['--query-gpu=name,memory.total,compute_cap,driver_version', '--format=csv,noheader,nounits'])
  if (!out) return []
  return out
    .split(/\r?\n/)
    .map((l) => l.split(',').map((s) => s.trim()))
    .filter((cols) => cols.length >= 4 && cols[0])
    .map(([name, mem, cc, driver]) => ({
      vendor: 'nvidia' as const,
      name: name!,
      vramMb: Number.isFinite(Number(mem)) ? Number(mem) : null,
      computeCapability: Number.isFinite(Number(cc)) ? Number(cc) : null,
      driver: driver || null,
    }))
}

/** Windows: adapter names and VRAM for any vendor (AdapterRAM caps at 4 GB, so it is only a lower bound). */
async function windowsGpus(): Promise<GpuInfo[]> {
  const out = await exec('powershell.exe', [
    '-NoProfile',
    '-Command',
    'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress',
  ])
  if (!out) return []
  try {
    const raw = JSON.parse(out) as { Name?: string; AdapterRAM?: number; DriverVersion?: string } | { Name?: string; AdapterRAM?: number; DriverVersion?: string }[]
    return (Array.isArray(raw) ? raw : [raw])
      .filter((g) => g.Name && !/basic display|remote/i.test(g.Name))
      .map((g) => ({
        vendor: vendorFromName(g.Name!),
        name: g.Name!,
        vramMb: g.AdapterRAM && g.AdapterRAM < 4294967295 ? Math.round(g.AdapterRAM / 1048576) : null,
        computeCapability: null,
        driver: g.DriverVersion ?? null,
      }))
  } catch {
    return []
  }
}

/** Linux AMD: VRAM from sysfs. */
async function linuxAmdVram(): Promise<number | null> {
  try {
    for (const card of await fsp.readdir('/sys/class/drm')) {
      const file = path.join('/sys/class/drm', card, 'device', 'mem_info_vram_total')
      const bytes = Number(await fsp.readFile(file, 'utf8').catch(() => ''))
      if (bytes > 0) return Math.round(bytes / 1048576)
    }
  } catch {
    /* not available */
  }
  return null
}

function vendorFromName(name: string): GpuVendor {
  if (/nvidia|geforce|quadro|rtx|gtx|tesla/i.test(name)) return 'nvidia'
  if (/amd|radeon|ati /i.test(name)) return 'amd'
  if (/intel|iris|uhd|arc/i.test(name)) return 'intel'
  if (/apple/i.test(name)) return 'apple'
  return 'other'
}

/** Chromium's view of the GPUs: works on every OS, gives vendor and model (no VRAM). */
async function chromiumGpus(): Promise<GpuInfo[]> {
  try {
    const info = (await app.getGPUInfo('basic')) as { gpuDevice?: { vendorId?: number; deviceId?: number; driverVersion?: string; deviceString?: string }[] }
    return (info.gpuDevice ?? [])
      .filter((d) => d.vendorId)
      .map((d) => ({
        vendor: VENDOR_IDS[d.vendorId!] ?? 'other',
        name: d.deviceString || `${VENDOR_IDS[d.vendorId!] ?? 'GPU'} ${d.deviceId?.toString(16) ?? ''}`.trim(),
        vramMb: null,
        computeCapability: null,
        driver: d.driverVersion ?? null,
      }))
  } catch {
    return []
  }
}

async function freeDiskMb(dir: string): Promise<number | null> {
  try {
    await fsp.mkdir(dir, { recursive: true })
    const s = await fsp.statfs(dir)
    return Math.round((s.bavail * s.bsize) / 1048576)
  } catch {
    return null
  }
}

/** Merges probes: precise NVIDIA data first, then the OS / Chromium list for other vendors. */
function mergeGpus(primary: GpuInfo[], others: GpuInfo[]): GpuInfo[] {
  const result = [...primary]
  for (const g of others) {
    if (g.vendor === 'nvidia' && primary.some((p) => p.vendor === 'nvidia')) continue
    if (result.some((r) => r.vendor === g.vendor && (r.name === g.name || g.name.startsWith(r.vendor)))) continue
    result.push(g)
  }
  return result
}

/** Visual Studio (Build Tools) with the C++ toolset: its install path, via vswhere. */
export async function msvcInstallPath(): Promise<string | null> {
  if (process.platform !== 'win32') return null
  const vswhere = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  const out = await exec(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'])
  return out?.trim() || null
}

async function hasCxx(): Promise<boolean | null> {
  if (process.platform === 'win32') {
    if (await msvcInstallPath()) return true
    // vswhere missing entirely = no Visual Studio installer on this machine.
    return false
  }
  const out = (await exec('c++', ['--version'])) ?? (await exec(process.platform === 'darwin' ? 'clang++' : 'g++', ['--version']))
  return out ? true : false
}

/** CUDA Toolkit compiler and where it lives (CUDA_HOME for builds). */
export async function nvccInfo(): Promise<{ version: string; home: string | null } | null> {
  const candidates = [process.env.CUDA_PATH, process.env.CUDA_HOME].filter((p): p is string => !!p).map((home) => ({ home, bin: path.join(home, 'bin', process.platform === 'win32' ? 'nvcc.exe' : 'nvcc') }))
  for (const c of [...candidates, { home: null, bin: 'nvcc' }]) {
    const out = await exec(c.bin, ['--version'])
    const m = out && /release\s+(\d+\.\d+)/.exec(out)
    if (m) return { version: m[1]!, home: c.home ?? (c.bin === 'nvcc' && process.platform !== 'win32' ? '/usr/local/cuda' : null) }
  }
  return null
}

let toolchainCache: { cxx: boolean | null; nvcc: string | null } | null = null

let cached: { at: number; gpus: GpuInfo[] } | null = null
const GPU_CACHE_MS = 5 * 60 * 1000

export async function detectHardware(): Promise<HardwareProfile> {
  const platform = process.platform
  if (!cached || Date.now() - cached.at > GPU_CACHE_MS) {
    const [nvidia, chromium, win] = await Promise.all([nvidiaGpus(), chromiumGpus(), platform === 'win32' ? windowsGpus() : Promise.resolve([])])
    let gpus = mergeGpus(nvidia, [...win, ...chromium])
    if (platform === 'linux') {
      const vram = await linuxAmdVram()
      if (vram) gpus = gpus.map((g) => (g.vendor === 'amd' && g.vramMb == null ? { ...g, vramMb: vram } : g))
    }
    if (platform === 'darwin' && process.arch === 'arm64' && !gpus.some((g) => g.vendor === 'apple')) {
      gpus.push({ vendor: 'apple', name: os.cpus()[0]?.model ?? 'Apple Silicon', vramMb: null, computeCapability: null, driver: null })
    }
    cached = { at: Date.now(), gpus }
    toolchainCache = null
  }
  // A local copy: a concurrent call refreshing the GPUs resets the cache while this one awaits
  // (the model list checks every model at once), which used to return toolchain: null.
  let toolchain = toolchainCache
  if (!toolchain) {
    const [cxx, nvcc] = await Promise.all([hasCxx().catch(() => null), nvccInfo().catch(() => null)])
    toolchain = toolchainCache = { cxx, nvcc: nvcc?.version ?? null }
  }
  const cpus = os.cpus()
  return {
    os: { platform, release: os.release(), arch: process.arch },
    cpu: { model: cpus[0]?.model.trim() ?? 'CPU', cores: cpus.length },
    ramMb: Math.round(os.totalmem() / 1048576),
    freeDiskMb: await freeDiskMb(path.join(app.getPath('userData'), 'ai')),
    gpus: cached.gpus,
    toolchain,
  }
}
