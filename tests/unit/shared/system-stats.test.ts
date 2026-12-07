import { describe, expect, it } from 'vitest'
import { cpuPercent, parseDiskstats, parseNvidiaSmi } from '@shared/system/stats'

describe('live system usage', () => {
  it('measures CPU use between two readings', () => {
    const a = [{ times: { user: 100, nice: 0, sys: 50, idle: 850, irq: 0 } }, { times: { user: 0, nice: 0, sys: 0, idle: 1000, irq: 0 } }]
    const b = [{ times: { user: 150, nice: 0, sys: 100, idle: 950, irq: 0 } }, { times: { user: 0, nice: 0, sys: 0, idle: 1200, irq: 0 } }]
    // 100 busy out of 400 ticks.
    expect(cpuPercent(a, b)).toBeCloseTo(25)
    expect(cpuPercent(a, a)).toBe(0)
  })

  it('reads a line of nvidia-smi', () => {
    expect(parseNvidiaSmi('NVIDIA GeForce RTX 5070, 37, 4120, 12227, 54')).toEqual({ name: 'NVIDIA GeForce RTX 5070', percent: 37, vramUsedMb: 4120, vramTotalMb: 12227, tempC: 54 })
    expect(parseNvidiaSmi('NVIDIA GeForce RTX 5070, 37, 4120, 12227, [N/A]')?.tempC).toBeNull()
    expect(parseNvidiaSmi('No devices were found')).toBeNull()
    expect(parseNvidiaSmi('GPU, [N/A], 1, 2, 3')).toBeNull()
  })

  it('counts whole disks only in /proc/diskstats', () => {
    const text = [
      '   8       0 sda 100 0 2000 0 50 0 1000 0 0 0 0',
      '   8       1 sda1 100 0 2000 0 50 0 1000 0 0 0 0',
      ' 259       0 nvme0n1 10 0 200 0 5 0 100 0 0 0 0',
      ' 259       1 nvme0n1p1 10 0 200 0 5 0 100 0 0 0 0',
      '   7       0 loop0 99 0 9999 0 0 0 0 0 0 0 0',
    ].join('\n')
    expect(parseDiskstats(text)).toEqual({ read: 2200 * 512, written: 1100 * 512 })
  })
})
