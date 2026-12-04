import { describe, expect, it } from 'vitest'
import { createMaterial } from '@/core/project/factory'
import { commitPatch, initialTexels } from '@/lib/paint/paint-base'
import { findBinding } from '@/lib/keymap/keymap'

const size = { width: 2, height: 1 }

describe('paint channel start and commit', () => {
  it('bakes the base color into albedo and neutralises it on commit', () => {
    const m = createMaterial({ name: 'm', baseColor: '#804020' })
    expect(Array.from(initialTexels(m, 'albedo', size).slice(0, 4))).toEqual([128, 64, 32, 255])
    const map = new Uint8ClampedArray([255, 255, 255, 255, 0, 128, 255, 255])
    expect(Array.from(initialTexels(m, 'albedo', size, map).slice(4, 8))).toEqual([0, 32, 32, 255])
    expect(commitPatch(m, 'albedo')).toEqual({ baseColor: '#ffffff' })
  })

  it('stores roughness / metallic as gray values from the G / B channels', () => {
    const m = { ...createMaterial({ name: 'm' }), roughness: 0.5, metallic: 1 }
    expect(initialTexels(m, 'roughness', size)[0]).toBe(128)
    const map = new Uint8ClampedArray([0, 200, 100, 255, 0, 0, 0, 255])
    expect(Array.from(initialTexels(m, 'roughness', size, map).slice(0, 3))).toEqual([100, 100, 100])
    expect(Array.from(initialTexels(m, 'metallic', size, map).slice(0, 3))).toEqual([100, 100, 100])
    expect(commitPatch(m, 'roughness')).toEqual({ roughness: 1 })
  })

  it('keeps emission strength when committing', () => {
    const m = { ...createMaterial({ name: 'm' }), emissive: '#ff0000', emissiveIntensity: 3 }
    expect(Array.from(initialTexels(m, 'emission', size).slice(0, 3))).toEqual([255, 0, 0])
    expect(commitPatch(m, 'emission')).toEqual({ emissive: '#ffffff', emissiveIntensity: 3 })
  })

  it('undoes paint strokes first while painting', () => {
    expect(findBinding('Ctrl+Z', { workspace: 'paint-materials', editMode: false, paintMode: true })?.command).toBe('paint.undo')
    expect(findBinding('Ctrl+Z', { workspace: 'paint-materials', editMode: false })?.command).toBe('edit.undo')
  })
})
