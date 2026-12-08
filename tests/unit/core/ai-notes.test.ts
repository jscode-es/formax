import { describe, expect, it } from 'vitest'
import { hasNotes, notesScale, parseNotes } from '@/core/ai/notes'

const close = (v: Record<string, number>, want: Record<string, number>) => {
  for (const k of Object.keys(want)) expect(v[k]).toBeCloseTo(want[k]!, 5)
}

describe('generation notes', () => {
  it('reads sizes in Spanish and English, with units', () => {
    expect(parseNotes('Mide 1,8 m de alto').sizes).toEqual([{ axis: 'y', metres: 1.8 }])
    expect(parseNotes('60 cm de ancho y 40 de fondo').sizes).toEqual([
      { axis: 'x', metres: 0.6 },
      { axis: 'z', metres: 0.4 },
    ])
    expect(parseNotes('profundidad: 300 mm').sizes).toEqual([{ axis: 'z', metres: 0.3 }])
    expect(parseNotes('it is 1 m tall and 50cm deep').sizes).toEqual([
      { axis: 'y', metres: 1 },
      { axis: 'z', metres: 0.5 },
    ])
    expect(parseNotes('depth: 30cm').sizes).toEqual([{ axis: 'z', metres: 0.3 }])
  })

  it('reads width × height × depth', () => {
    expect(parseNotes('una caja de 60×80×40 cm').sizes).toEqual([
      { axis: 'x', metres: 0.6 },
      { axis: 'y', metres: 0.8 },
      { axis: 'z', metres: 0.4 },
    ])
  })

  it('reads equal axes, ratios and multipliers', () => {
    expect(parseNotes('El fondo es igual que el ancho').ratios).toEqual([{ axis: 'z', of: 'x', factor: 1 }])
    expect(parseNotes('tan profundo como ancho').ratios).toEqual([{ axis: 'z', of: 'x', factor: 1 }])
    expect(parseNotes('base cuadrada').ratios).toEqual([{ axis: 'z', of: 'x', factor: 1 }])
    expect(parseNotes('as deep as it is wide').ratios).toEqual([{ axis: 'z', of: 'x', factor: 1 }])
    expect(parseNotes('el doble de fondo que de ancho').ratios).toEqual([{ axis: 'z', of: 'x', factor: 2 }])
    expect(parseNotes('twice as tall as wide').ratios).toEqual([{ axis: 'y', of: 'x', factor: 2 }])
    expect(parseNotes('la mitad de alto').multipliers).toEqual([{ axis: 'y', factor: 0.5 }])
    expect(parseNotes('el doble de alto').sizes).toEqual([])
  })

  it('ignores what it does not understand', () => {
    const n = parseNotes('madera vieja, estilo medieval, con remaches')
    expect(hasNotes(n)).toBe(false)
  })

  it('one size scales the whole model', () => {
    close(notesScale({ x: 1, y: 2, z: 1 }, parseNotes('1 m de alto')), { x: 0.5, y: 0.5, z: 0.5 })
  })

  it('several sizes set each axis; height leads the others', () => {
    // A box seen from the front: almost no depth in the generated model.
    close(notesScale({ x: 0.6, y: 0.4, z: 0.05 }, parseNotes('60 cm de ancho y 40 cm de fondo')), { x: 1, y: 1, z: 8 })
    close(notesScale({ x: 2, y: 1, z: 1 }, parseNotes('ancho 1 m, alto 2 m')), { x: 0.5, y: 2, z: 2 })
  })

  it('ratios use the axis after its own scaling, multipliers apply last', () => {
    close(notesScale({ x: 1, y: 1, z: 0.1 }, parseNotes('el fondo igual que el ancho')), { x: 1, y: 1, z: 10 })
    close(notesScale({ x: 1, y: 1, z: 0.5 }, parseNotes('base cuadrada, el doble de alto')), { x: 1, y: 2, z: 2 })
    close(notesScale({ x: 1, y: 1, z: 1 }, parseNotes('2 m de ancho, tan profundo como ancho')), { x: 2, y: 2, z: 2 })
  })

  it('leaves flat axes alone', () => {
    close(notesScale({ x: 1, y: 0, z: 1 }, parseNotes('el doble de alto')), { x: 1, y: 1, z: 1 })
  })
})

describe('scaleContentAxes', async () => {
  const { scaleContentAxes } = await import('@/core/commands/scene-commands')
  const node = (rotation: [number, number, number]) => ({
    id: 'n', kind: 'group', name: 'n', parentId: null, children: [], visible: true,
    transform: { position: [1, 2, 3], rotation, scale: [1, 1, 1] },
  })
  const content = (rotation: [number, number, number]) => ({ nodes: [node(rotation)], meshes: {}, materials: [], rootIds: ['n'] }) as never

  it('scales root positions and scales per axis', () => {
    const out = scaleContentAxes(content([0, 0, 0]), [1, 2, 8]) as { nodes: { transform: { position: number[]; scale: number[] } }[] }
    expect(out.nodes[0]!.transform.position).toEqual([1, 4, 24])
    expect(out.nodes[0]!.transform.scale).toEqual([1, 2, 8])
  })

  it('a rotated root scales uniformly (no shear)', () => {
    const out = scaleContentAxes(content([0, 1, 0]), [1, 2, 4]) as { nodes: { transform: { scale: number[] } }[] }
    for (const v of out.nodes[0]!.transform.scale) expect(v).toBeCloseTo(2, 6)
  })
})
