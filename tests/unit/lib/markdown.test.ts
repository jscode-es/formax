import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown } from '@/lib/markdown/parse'

describe('markdown parser', () => {
  it('parses inline markup', () => {
    expect(parseInline('a **b** *c* `d` ~~e~~')).toEqual(['a ', { t: 'b', c: ['b'] }, ' ', { t: 'i', c: ['c'] }, ' ', { t: 'code', v: 'd' }, ' ', { t: 's', c: ['e'] }])
  })

  it('keeps only safe links', () => {
    expect(parseInline('[x](https://a.b)')).toEqual([{ t: 'a', href: 'https://a.b', c: ['x'] }])
    expect(parseInline('[x](javascript:alert(1))')).toEqual(['x', ')'])
  })

  it('does not treat code content as markup', () => {
    expect(parseInline('`**no**`')).toEqual([{ t: 'code', v: '**no**' }])
  })

  it('parses headings, lists, code and tables', () => {
    const md = [
      '## Hecho',
      '',
      'He creado:',
      '- un **cubo**',
      '- una esfera',
      '  - anidada',
      '',
      '1. uno',
      '2. dos',
      '',
      '```ts',
      'const a = 1',
      '```',
      '',
      '| Objeto | Tris |',
      '|---|--:|',
      '| Cubo | 12 |',
    ].join('\n')
    const blocks = parseMarkdown(md)
    expect(blocks.map((b) => b.type)).toEqual(['h', 'p', 'list', 'list', 'code', 'table'])
    const ul = blocks[2] as Extract<(typeof blocks)[number], { type: 'list' }>
    expect(ul.ordered).toBe(false)
    expect(ul.items).toHaveLength(2)
    expect(ul.items[1]!.children[0]!.type).toBe('list')
    expect((blocks[3] as { ordered: boolean }).ordered).toBe(true)
    expect((blocks[4] as { text: string }).text).toBe('const a = 1')
    const table = blocks[5] as Extract<(typeof blocks)[number], { type: 'table' }>
    expect(table.align).toEqual([null, 'right'])
    expect(table.rows[0]![1]).toEqual(['12'])
  })

  it('handles an unclosed code fence (streaming)', () => {
    expect(parseMarkdown('```\nhalf').map((b) => b.type)).toEqual(['code'])
  })
})
