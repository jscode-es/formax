/**
 * AI › Compare settings (B19.0.3): the same image generated with several settings, one after
 * another, so the results can be compared side by side (and in the comparator) with their time and
 * memory. Pure data and helpers; the run itself is in lib/ai/bench.ts.
 */

/** Local shape providers a comparison can use (same ids as AI › Shape model). */
export type BenchProvider = 'hunyuan3d' | 'hunyuan3d21' | 'trellis' | 'trellis2' | 'triposg'
/** Who paints each result afterwards: nobody, or a local painter (same ids as AI › Texture model). */
export type BenchPainter = 'none' | 'hunyuan3d-2paint' | 'trellis2-texture'

/** Settings that differ from the AI options for one run (the rest come from the AI panel). */
export interface BenchParams {
  steps?: number
  guidance?: number
  octreeResolution?: 256 | 384 | 512
  fast?: boolean
  resolution?: 512 | 1024 | 1536
}

export interface BenchConfig {
  /** Stable id, also the start of the file name (`a-medium-fast.glb`). */
  id: string
  provider: BenchProvider
  params: BenchParams
}

/**
 * The settings offered to compare, in the order they are generated: the quick ones first, so the
 * first results arrive early. They follow the baseline of the 2026-12-09 bench (A–E).
 */
export const BENCH_CONFIGS: readonly BenchConfig[] = [
  { id: 'medium-fast', provider: 'hunyuan3d', params: { fast: true } },
  { id: 'medium-quality', provider: 'hunyuan3d', params: { fast: false, steps: 50, octreeResolution: 512 } },
  { id: 'max', provider: 'trellis', params: {} },
  { id: 'max2-1024', provider: 'trellis2', params: { resolution: 1024, steps: 12 } },
  { id: 'max2-1536', provider: 'trellis2', params: { resolution: 1536, steps: 12 } },
  { id: 'pro', provider: 'triposg', params: { steps: 50, guidance: 7 } },
  { id: 'ultra', provider: 'hunyuan3d21', params: { steps: 50, octreeResolution: 512 } },
]

/** Ids checked when the dialog opens: one quick and one careful run of the default model, plus Shape Max 2. */
export const DEFAULT_BENCH_IDS: readonly string[] = ['medium-fast', 'medium-quality', 'max2-1024']

export const MAX_BENCH_RUNS = BENCH_CONFIGS.length

/** The chosen configurations, in catalogue order, without unknown ids or repeats. */
export function planBench(ids: readonly string[]): BenchConfig[] {
  const wanted = new Set(ids)
  return BENCH_CONFIGS.filter((c) => wanted.has(c.id))
}

/** Run letter: a, b, c… (the comparator and the plan name the results this way). */
export function runLetter(index: number): string {
  let n = index
  let out = ''
  do {
    out = String.fromCharCode(97 + (n % 26)) + out
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return out
}

/** File name of a run's model: letter, settings and painter, safe on every system. */
export function runFileName(index: number, config: BenchConfig, painter: BenchPainter): string {
  const paint = painter === 'none' ? '' : `-${painter === 'trellis2-texture' ? 'paintmax' : 'paintpro'}`
  return `${runLetter(index)}-${config.id}${paint}.glb`
}

/** Folder name for one comparison: `comparison-2026-12-10-1830`. */
export function benchFolderName(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `comparison-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`
}

/** One result as written to runs.json. */
export interface BenchRun {
  letter: string
  configId: string
  /** ForMax name of the shape model (e.g. "ForMax Shape Medium"). */
  model: string
  painter: string | null
  /** Settings really sent to the model. */
  settings: Record<string, number | boolean | string>
  status: 'ok' | 'failed' | 'cancelled' | 'skipped'
  /** Why it failed or was skipped (readable text). */
  reason?: string
  /** File name of the model next to runs.json. */
  file?: string
  /** Wall time of the shape, from the click to the model in the scene (includes loading the model). */
  shapeSeconds?: number
  /** Time inside the model's engine (without loading), when the engine reports it. */
  engineSeconds?: number
  textureSeconds?: number
  /** Peak GPU memory PyTorch used for the shape (GB), when the engine reports it. */
  peakVramGb?: number
  triangles?: number
}

export interface BenchReport {
  format: 'formax-bench'
  version: 1
  createdAt: string
  app: string
  /** Reference image file name, next to runs.json. */
  image: string
  seed: number
  hardware: { gpu: string | null; vramMb: number | null; ramMb: number | null; os: string | null }
  runs: BenchRun[]
}

/** The runs.json document (the comparator reads it to label each model). */
export function benchReport(input: Omit<BenchReport, 'format' | 'version'>): BenchReport {
  return { format: 'formax-bench', version: 1, ...input }
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits

/** Seconds with one decimal (what runs.json keeps). */
export function seconds(ms: number): number {
  return round(ms / 1000, 1)
}

/** "1 min 55 s", "48 s" — the way the plan writes times. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const m = Math.floor(s / 60)
  return m ? `${m} min ${s % 60} s` : `${s} s`
}

/** One line per run for the summary notice and the log: "a · medium-fast · 1 min 55 s · 6.1 GB". */
export function runSummary(run: BenchRun): string {
  const parts = [run.letter, run.configId]
  if (run.status !== 'ok') parts.push(run.status)
  else {
    const total = (run.shapeSeconds ?? 0) + (run.textureSeconds ?? 0)
    parts.push(formatDuration(total))
    if (run.peakVramGb !== undefined) parts.push(`${round(run.peakVramGb, 1)} GB`)
    if (run.triangles !== undefined) parts.push(`${run.triangles} tris`)
  }
  return parts.join(' · ')
}
