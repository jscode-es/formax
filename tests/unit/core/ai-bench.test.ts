import { describe, expect, it } from 'vitest'
import { BENCH_CONFIGS, DEFAULT_BENCH_IDS, benchFolderName, benchReport, formatDuration, planBench, runFileName, runLetter, runSummary } from '@/core/ai/bench'

describe('AI › Compare settings (B19.0.3)', () => {
  it('keeps catalogue order, drops unknown ids and repeats', () => {
    expect(planBench(['ultra', 'medium-fast', 'nope', 'medium-fast']).map((c) => c.id)).toEqual(['medium-fast', 'ultra'])
    expect(planBench([])).toEqual([])
  })

  it('has unique ids and the defaults exist', () => {
    const ids = BENCH_CONFIGS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of DEFAULT_BENCH_IDS) expect(ids).toContain(id)
  })

  it('names runs a, b, c… like the plan', () => {
    expect([0, 1, 25, 26, 27].map(runLetter)).toEqual(['a', 'b', 'z', 'aa', 'ab'])
  })

  it('builds safe file and folder names', () => {
    const config = BENCH_CONFIGS[0]!
    expect(runFileName(0, config, 'none')).toBe('a-medium-fast.glb')
    expect(runFileName(2, config, 'trellis2-texture')).toBe('c-medium-fast-paintmax.glb')
    expect(runFileName(1, config, 'hunyuan3d-2paint')).toBe('b-medium-fast-paintpro.glb')
    expect(benchFolderName(new Date(2026, 11, 10, 18, 5))).toBe('comparison-2026-12-10-1805')
  })

  it('formats times the way the plan writes them', () => {
    expect(formatDuration(115)).toBe('1 min 55 s')
    expect(formatDuration(48.4)).toBe('48 s')
  })

  it('summarises a run in one line', () => {
    expect(runSummary({ letter: 'a', configId: 'medium-fast', model: 'M', painter: null, settings: {}, status: 'ok', shapeSeconds: 100, textureSeconds: 15, peakVramGb: 6.14, triangles: 40000 })).toBe('a · medium-fast · 1 min 55 s · 6.1 GB · 40000 tris')
    expect(runSummary({ letter: 'b', configId: 'ultra', model: 'U', painter: null, settings: {}, status: 'skipped' })).toBe('b · ultra · skipped')
  })

  it('writes a versioned runs.json document', () => {
    const report = benchReport({ createdAt: 'x', app: '0.1.0', image: 'reference.png', seed: 42, hardware: { gpu: null, vramMb: null, ramMb: null, os: null }, runs: [] })
    expect(report).toMatchObject({ format: 'formax-bench', version: 1, seed: 42 })
    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
  })
})
