import { describe, expect, it } from 'vitest'
import { decodeF32, parseEngineLine, toGenerationEvent } from '@shared/ai/engine-protocol'

const b64 = (arr: number[]) => Buffer.from(new Float32Array(arr).buffer).toString('base64')

describe('engine protocol', () => {
  it('ignores non-JSON noise from libraries', () => {
    expect(parseEngineLine('Loading weights… 45%')).toBeNull()
    expect(parseEngineLine('')).toBeNull()
    expect(parseEngineLine('{not json')).toBeNull()
  })

  it('parses stage events with real or unknown progress', () => {
    expect(parseEngineLine('{"type":"stage","jobId":"j","stage":"latent","progress":0.4}')).toEqual({ type: 'stage', jobId: 'j', stage: 'latent', progress: 0.4 })
    expect(parseEngineLine('{"type":"stage","jobId":"j","stage":"decode","progress":null}')?.type).toBe('stage')
  })

  it('passes job stats (time and peak VRAM) through to the renderer', () => {
    const msg = parseEngineLine('{"type":"stats","jobId":"j","seconds":12.5,"peakVramGb":6.21}')!
    expect(toGenerationEvent(msg)).toEqual({ type: 'stats', jobId: 'j', seconds: 12.5, peakVramGb: 6.21 })
    expect(toGenerationEvent(parseEngineLine('{"type":"stats","jobId":"j","seconds":3,"peakVramGb":null}')!)).toMatchObject({ peakVramGb: null })
    expect(() => parseEngineLine('{"type":"stats","jobId":"j","seconds":-1,"peakVramGb":null}')).toThrow()
  })

  it('rejects invalid protocol messages', () => {
    expect(() => parseEngineLine('{"type":"stage","jobId":"j","stage":"magic","progress":0}')).toThrow()
    expect(() => parseEngineLine('{"type":"stage","jobId":"j","stage":"latent","progress":7}')).toThrow()
  })

  it('decodes point payloads into typed arrays', () => {
    const msg = parseEngineLine(JSON.stringify({ type: 'points', jobId: 'j', source: 'voxels', positions: b64([0, 1, 2, 3, 4, 5]), resolution: 64 }))!
    const ev = toGenerationEvent(msg)
    expect(ev?.type).toBe('points')
    if (ev?.type === 'points') {
      expect(Array.from(ev.positions)).toEqual([0, 1, 2, 3, 4, 5])
      expect(ev.resolution).toBe(64)
    }
  })

  it('checks xyz triplets and matching colours', () => {
    expect(() => toGenerationEvent(parseEngineLine(JSON.stringify({ type: 'points', jobId: 'j', source: 'voxels', positions: b64([0, 1]) }))!)).toThrow()
    expect(() =>
      toGenerationEvent(parseEngineLine(JSON.stringify({ type: 'points', jobId: 'j', source: 'gaussians', positions: b64([0, 1, 2]), colors: b64([1]) }))!),
    ).toThrow()
  })

  it('decodeF32 round-trips', () => {
    expect(Array.from(decodeF32(b64([1.5, -2])))).toEqual([1.5, -2])
  })
})
