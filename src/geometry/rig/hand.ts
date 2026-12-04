/**
 * Hand and finger bones (B11.2), pure TS. Works in a hand frame: `u` from the wrist to the
 * fingertips, `f` forwards (the thumb side, +Z of a character facing +Z) and `n` their normal.
 * The four fingers are found by clustering the mesh across `f` beyond the knuckles, the thumb as
 * the part of the hand in front of the index finger. A mitten still gets four parallel chains
 * inside it (as the template would); with too few vertices the template proportions are used.
 */
import type { BoneSpec, V3 } from './rig'

export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'] as const

/** Knuckles sit at this fraction of the wrist → middle fingertip length. */
const KNUCKLE = 0.57
/** Phalanx joints as fractions of a finger's length (proximal, middle, distal). */
const PHALANX = [0, 0.45, 0.75, 1]

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

interface Frame {
  o: V3
  u: V3
  f: V3
  n: V3
  len: number
}

function frame(wrist: V3, tip: V3): Frame {
  const d = sub(tip, wrist)
  const u = norm(d)
  let f: V3 = sub([0, 0, 1], scale(u, u[2]))
  if (Math.hypot(...f) < 1e-6) f = [0, 1, 0]
  f = norm(f)
  return { o: wrist, u, f, n: cross(u, f), len: Math.hypot(...d) }
}

const toWorld = (F: Frame, a: number, b: number, c: number): V3 => add(add(add(F.o, scale(F.u, a)), scale(F.f, b)), scale(F.n, c))

export interface HandFit {
  /** End of the hand bone: the middle finger's knuckle. */
  knuckle: V3
  specs: BoneSpec[]
}

/** Finger and thumb bones of one hand from its proportions alone. */
export function templateHand(wrist: V3, tip: V3, side: 'L' | 'R'): HandFit {
  const F = frame(wrist, tip)
  const L = F.len
  const aK = KNUCKLE * L
  const fingers = new Map<string, V3[]>()
  const spread = [0.17, 0.06, -0.05, -0.15] // across the palm, in hand lengths
  const reach = [0.95, 1, 0.96, 0.85]
  FINGERS.slice(1).forEach((name, i) => {
    const aT = aK + (L - aK) * reach[i]!
    fingers.set(name, PHALANX.map((t) => toWorld(F, aK - (1 - reach[i]!) * 0.1 * L + (aT - aK) * t, spread[i]! * L, 0)))
  })
  fingers.set('Thumb', templateThumb(F))
  return { knuckle: fingers.get('Middle')![0]!, specs: chainSpecs(fingers, side) }
}

function templateThumb(F: Frame): V3[] {
  const L = F.len
  const base = toWorld(F, 0.12 * L, 0.12 * L, -0.04 * L)
  const end = toWorld(F, 0.5 * L, 0.38 * L, -0.08 * L)
  return PHALANX.map((t) => add(base, scale(sub(end, base), t)))
}

function chainSpecs(fingers: Map<string, V3[]>, side: 'L' | 'R'): BoneSpec[] {
  const out: BoneSpec[] = []
  for (const name of FINGERS) {
    const j = fingers.get(name)!
    for (let k = 0; k < 3; k++) out.push({ name: `${name}${k + 1}.${side}`, parent: k ? `${name}${k}.${side}` : `Hand.${side}`, head: j[k]!, tail: j[k + 1]! })
  }
  return out
}

/** 1D k-means with sorted, quantile-seeded centres (deterministic). */
function kmeans1(values: number[], k: number): { centres: number[]; counts: number[] } {
  const v = [...values].sort((a, b) => a - b)
  let centres = Array.from({ length: k }, (_, i) => v[Math.min(v.length - 1, Math.floor(((i + 0.5) / k) * v.length))]!)
  let counts = new Array<number>(k).fill(0)
  for (let it = 0; it < 30; it++) {
    const sum = new Array<number>(k).fill(0)
    counts = new Array<number>(k).fill(0)
    for (const x of v) {
      let best = 0
      for (let c = 1; c < k; c++) if (Math.abs(x - centres[c]!) < Math.abs(x - centres[best]!)) best = c
      sum[best]! += x
      counts[best]!++
    }
    const next = centres.map((c, i) => (counts[i] ? sum[i]! / counts[i]! : c))
    if (next.every((c, i) => Math.abs(c - centres[i]!) < 1e-7)) break
    centres = next
  }
  return { centres, counts }
}

/**
 * Fingers fitted to the mesh. `positions` are world vertices; `wrist` and `tip` come from the
 * arm fit (tip = farthest point of the hand). Returns the template when the fingers cannot be
 * told apart.
 */
export function fitHand(positions: Float32Array, wrist: V3, tip: V3, side: 'L' | 'R'): HandFit {
  const F = frame(wrist, tip)
  const L = F.len
  if (L < 1e-6) return templateHand(wrist, tip, side)
  // Hand vertices in frame coordinates.
  const A: number[] = [], B: number[] = [], C: number[] = []
  for (let i = 0; i < positions.length; i += 3) {
    const d: V3 = [positions[i]! - F.o[0], positions[i + 1]! - F.o[1], positions[i + 2]! - F.o[2]]
    const a = dot(d, F.u)
    if (a < -0.05 * L || a > 1.05 * L) continue
    const b = dot(d, F.f), c = dot(d, F.n)
    if (Math.hypot(b, c) > 0.7 * L) continue
    A.push(a), B.push(b), C.push(c)
  }
  const aK = KNUCKLE * L
  const fingerLen = L - aK
  // Fingers: cluster across the palm, in the first half of the fingers (all four exist there).
  const across: number[] = []
  for (let i = 0; i < A.length; i++) if (A[i]! > aK + 0.1 * fingerLen && A[i]! < aK + 0.55 * fingerLen) across.push(B[i]!)
  if (across.length < 24) return templateHand(wrist, tip, side)
  const { centres, counts } = kmeans1(across, 4)
  const spacing = (centres[3]! - centres[0]!) / 3
  if (counts.some((n) => n < 4) || spacing < 0.04 * L || spacing > 0.3 * L) return templateHand(wrist, tip, side)
  // Front to back: index (thumb side, +f) … little.
  const order = [3, 2, 1, 0]
  const fingers = new Map<string, V3[]>()
  /** Outline centre (b, c) of the vertices with `a` near `at` that `keep` accepts. */
  const section = (at: number, half: number, keep: (b: number, c: number) => boolean): [number, number] | null => {
    let b0 = Infinity, b1 = -Infinity, c0 = Infinity, c1 = -Infinity, n = 0
    for (let i = 0; i < A.length; i++) {
      if (Math.abs(A[i]! - at) > half || !keep(B[i]!, C[i]!)) continue
      b0 = Math.min(b0, B[i]!), b1 = Math.max(b1, B[i]!), c0 = Math.min(c0, C[i]!), c1 = Math.max(c1, C[i]!)
      n++
    }
    return n >= 3 ? [(b0 + b1) / 2, (c0 + c1) / 2] : null
  }
  const half = 0.035 * L
  FINGERS.slice(1).forEach((name, i) => {
    const ci = order[i]!
    // Follow the finger outwards from its cluster: each section is searched around the previous
    // centre, so a neighbour's curled tip is not mistaken for this finger.
    const win = spacing * 0.35
    let cur = centres[ci]!
    const trace: [number, number, number][] = [] // a, b, c
    const step = 0.02 * L
    for (let a = aK + 0.3 * fingerLen; a <= 1.05 * L; a += step) {
      const s = section(a, step * 0.75, (b) => Math.abs(b - cur) < win)
      if (!s) break
      cur = s[0]
      trace.push([a, s[0], s[1]])
    }
    if (!trace.length) trace.push([aK + 0.3 * fingerLen, centres[ci]!, 0])
    const last = trace[trace.length - 1]!
    let aT = last[0]
    for (let k = 0; k < A.length; k++) if (A[k]! > aT && A[k]! < last[0] + step * 2 && Math.abs(B[k]! - last[1]) < win) aT = A[k]!
    /** Finger centre line across the palm at `a` (clamped to the traced part). */
    const along = (a: number): [number, number] => {
      if (a <= trace[0]![0]) return [trace[0]![1], trace[0]![2]]
      for (let k = 1; k < trace.length; k++) {
        const p = trace[k - 1]!, q = trace[k]!
        if (a <= q[0]) {
          const t = (a - p[0]) / (q[0] - p[0])
          return [p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]
        }
      }
      return [last[1], last[2]]
    }
    const len = Math.max(aT - aK, 0.3 * fingerLen)
    // Shorter outer fingers have their knuckles a little further back.
    const start = aK - (fingerLen - len) * 0.3
    fingers.set(name, PHALANX.map((t, k) => {
      const a = k === 3 ? start + (aT - start) * 0.97 : start + (aT - start) * t
      const [b0, c0] = along(a)
      const s = k === 3 ? null : section(a, half, (b) => Math.abs(b - b0) < win)
      return toWorld(F, a, s ? s[0] : b0, s ? s[1] : c0)
    }))
  })
  // Thumb: hand vertices in front of the index finger, before the fingertips.
  const front = centres[3]! + spacing * 0.6
  let tipI = -1, best = -Infinity
  for (let i = 0; i < A.length; i++) {
    if (B[i]! < front || A[i]! > aK + 0.5 * fingerLen) continue
    const score = A[i]! + B[i]! // out and forward
    if (score > best) best = score, tipI = i
  }
  if (tipI < 0) {
    fingers.set('Thumb', templateThumb(F))
    return { knuckle: fingers.get('Middle')![0]!, specs: chainSpecs(fingers, side) }
  }
  const palm = section(0.15 * L, half, () => true)
  const base: [number, number, number] = [0.12 * L, (palm ? palm[0] : 0) + spacing * 1.2, palm ? palm[1] : 0]
  const end: [number, number, number] = [A[tipI]!, B[tipI]!, C[tipI]!]
  const dir = norm(sub(end, base))
  const tlen = Math.hypot(...sub(end, base))
  const joints = PHALANX.map((t, k) => {
    const p = add(base, scale(sub(end, base), k === 3 ? 0.95 : t))
    if (k === 0) return toWorld(F, ...p)
    // Centre of the thumb's cross-section perpendicular to its direction.
    let s0: V3 = [Infinity, Infinity, Infinity], s1: V3 = [-Infinity, -Infinity, -Infinity], n = 0
    for (let i = 0; i < A.length; i++) {
      const q: V3 = [A[i]!, B[i]!, C[i]!]
      const d = sub(q, p)
      if (Math.abs(dot(d, dir)) > 0.06 * tlen || Math.hypot(...sub(d, scale(dir, dot(d, dir)))) > 0.3 * tlen) continue
      s0 = [Math.min(s0[0], q[0]), Math.min(s0[1], q[1]), Math.min(s0[2], q[2])]
      s1 = [Math.max(s1[0], q[0]), Math.max(s1[1], q[1]), Math.max(s1[2], q[2])]
      n++
    }
    const c: V3 = n >= 3 && k < 3 ? scale(add(s0, s1), 0.5) : p
    return toWorld(F, c[0], c[1], c[2])
  })
  fingers.set('Thumb', joints)
  return { knuckle: fingers.get('Middle')![0]!, specs: chainSpecs(fingers, side) }
}
