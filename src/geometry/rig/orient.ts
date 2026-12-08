/**
 * Which way a standing humanoid faces (B11.2): generated characters often come in sideways or
 * back to the camera, while the humanoid fit expects it facing +Z with the arms along X. The
 * shoulders, chest and any outstretched arms are wider than they are deep, which gives the
 * side-to-side axis; the feet, which reach further forward than the ankles, give the front.
 * Pure TS.
 */
import type { Box, V3 } from './rig'

export interface Facing {
  /** Yaw of the character: it faces (sin yaw, 0, cos yaw). 0, ±π/2 or π. */
  yaw: number
  /** False when the cues disagree or are too weak; the yaw is then the best guess. */
  sure: boolean
}

/** Half-extents along X and Z, and the X/Z midpoints, of the points in a height band. */
function band(p: Float32Array, y0: number, y1: number): { ex: number; ez: number; mx: number; mz: number; n: number } {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, n = 0
  for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1]!
    if (y < y0 || y > y1) continue
    const x = p[i]!, z = p[i + 2]!
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (z < z0) z0 = z
    if (z > z1) z1 = z
    n++
  }
  return n ? { ex: (x1 - x0) / 2, ez: (z1 - z0) / 2, mx: (x0 + x1) / 2, mz: (z0 + z1) / 2, n } : { ex: 0, ez: 0, mx: 0, mz: 0, n: 0 }
}

export function humanoidFacing(positions: Float32Array, box: Box): Facing {
  const h = box.max[1] - box.min[1]
  const at = (f: number) => box.min[1] + f * h
  // Side-to-side axis: chest and the upper body (arms included) are wider than deep.
  const chest = band(positions, at(0.68), at(0.78))
  const upper = band(positions, at(0.55), at(0.92))
  const wideX = chest.ex + upper.ex
  const wideZ = chest.ez + upper.ez
  const sideways = wideZ > wideX * 1.1
  const sideClear = Math.max(wideX, wideZ) > Math.min(wideX, wideZ) * 1.1
  // Front: the soles reach further forward than the ankles above them.
  const sole = band(positions, at(0), at(0.03))
  const ankle = band(positions, at(0.07), at(0.12))
  const lean = sole.n && ankle.n ? (sideways ? sole.mx - ankle.mx : sole.mz - ankle.mz) : 0
  const frontClear = Math.abs(lean) > h * 0.008
  const ahead = lean >= 0 ? 1 : -1
  const yaw = sideways ? (ahead * Math.PI) / 2 : ahead > 0 ? 0 : Math.PI
  return { yaw, sure: sideClear && frontClear }
}

/**
 * Which way a standing quadruped faces: the body is longer than wide (the long horizontal axis
 * of the trunk, between 30 % and 80 % of the height) and the head is the highest part, so the
 * points of the top band lean towards the front end.
 */
export function quadrupedFacing(positions: Float32Array, box: Box): Facing {
  const h = box.max[1] - box.min[1]
  const at = (f: number) => box.min[1] + f * h
  const trunk = band(positions, at(0.3), at(0.8))
  const alongX = trunk.ex > trunk.ez * 1.1
  const sideClear = Math.max(trunk.ex, trunk.ez) > Math.min(trunk.ex, trunk.ez) * 1.1
  // Mean position of the highest points along the long axis, against the trunk's middle.
  let sum = 0, n = 0
  for (let i = 0; i < positions.length; i += 3) {
    if (positions[i + 1]! < at(0.85)) continue
    sum += alongX ? positions[i]! - trunk.mx : positions[i + 2]! - trunk.mz
    n++
  }
  const lean = n ? sum / n : 0
  const half = alongX ? trunk.ex : trunk.ez
  const ahead = lean >= 0 ? 1 : -1
  const yaw = alongX ? (ahead * Math.PI) / 2 : ahead > 0 ? 0 : Math.PI
  return { yaw, sure: sideClear && n > 0 && Math.abs(lean) > half * 0.2 }
}

/** Rotates `p` about the vertical axis through `pivot` by `-yaw` (into the character's frame). */
export function toFacingFrame(p: Float32Array, pivot: V3, yaw: number): Float32Array {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const out = new Float32Array(p.length)
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]! - pivot[0], z = p[i + 2]! - pivot[2]
    out[i] = c * x - s * z
    out[i + 1] = p[i + 1]! - pivot[1]
    out[i + 2] = s * x + c * z
  }
  return out
}
