/**
 * Small Markdown parser for agent replies (CommonMark subset): headings, paragraphs, bold,
 * italic, strikethrough, inline code, fenced code, lists (nested by indentation), quotes,
 * tables, rules and links. Produces a tree that the UI renders as React elements: no raw HTML,
 * so model output can never inject markup. Links are kept only for http(s) and mailto.
 */

export type Inline =
  | string
  | { t: 'code'; v: string }
  | { t: 'b' | 'i' | 's'; c: Inline[] }
  | { t: 'a'; href: string; c: Inline[] }
  | { t: 'br' }

export interface ListItem {
  content: Inline[]
  children: Block[]
  /** Task list item: [ ] / [x]. */
  checked?: boolean
}

export type Block =
  | { type: 'p'; c: Inline[] }
  | { type: 'h'; level: number; c: Inline[] }
  | { type: 'code'; lang: string; text: string }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'table'; align: ('left' | 'center' | 'right' | null)[]; head: Inline[][]; rows: Inline[][][] }
  | { type: 'hr' }

const SAFE_LINK = /^(https?:\/\/|mailto:)/i

/** Inline markup. Order of the alternatives matters: code first (its content is literal). */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  const re = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|( {2,}|\\)\n/g
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    last = m.index + m[0].length
    if (m[1]) out.push({ t: 'code', v: m[2]!.replace(/^ (.*) $/, '$1') })
    else if (m[3] ?? m[4]) out.push({ t: 'b', c: parseInline((m[3] ?? m[4])!) })
    else if (m[5]) out.push({ t: 's', c: parseInline(m[5]) })
    else if (m[6] ?? m[7]) out.push({ t: 'i', c: parseInline((m[6] ?? m[7])!) })
    else if (m[8]) out.push(SAFE_LINK.test(m[9]!) ? { t: 'a', href: m[9]!, c: parseInline(m[8]) } : m[8])
    else if (m[10]) out.push({ t: 'a', href: m[10], c: [m[10]] })
    else out.push({ t: 'br' })
  }
  if (last < text.length) out.push(text.slice(last))
  // Soft line breaks inside a paragraph become spaces.
  return out.map((n) => (typeof n === 'string' ? n.replace(/\n/g, ' ') : n))
}

const indentOf = (line: string) => line.match(/^ */)![0].length
const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])\s+(.*)$/
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')
  return parseBlocks(lines)
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = []
  let i = 0
  const isBlank = (l: string | undefined) => l === undefined || l.trim() === ''

  while (i < lines.length) {
    const line = lines[i]!
    if (isBlank(line)) {
      i++
      continue
    }

    // Fenced code (``` or ~~~), unclosed fences run to the end (streaming replies).
    const fence = line.match(/^ *(`{3,}|~{3,})\s*([\w+#.-]*)/)
    if (fence) {
      const marker = fence[1]!
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i]!.trim().startsWith(marker)) body.push(lines[i++]!)
      i++
      blocks.push({ type: 'code', lang: fence[2] ?? '', text: body.join('\n') })
      continue
    }

    const heading = line.match(/^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
    if (heading) {
      blocks.push({ type: 'h', level: heading[1]!.length, c: parseInline(heading[2]!) })
      i++
      continue
    }

    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    if (/^ {0,3}>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && !isBlank(lines[i]) && /^ {0,3}>/.test(lines[i]!)) body.push(lines[i++]!.replace(/^ {0,3}> ?/, ''))
      blocks.push({ type: 'quote', blocks: parseBlocks(body) })
      continue
    }

    // Table: header row + separator row.
    if (line.includes('|') && TABLE_SEP.test(lines[i + 1] ?? '')) {
      const head = splitRow(line)
      const align = splitRow(lines[i + 1]!).map((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null,
      )
      i += 2
      const rows: Inline[][][] = []
      while (i < lines.length && !isBlank(lines[i]) && lines[i]!.includes('|')) rows.push(splitRow(lines[i++]!).map(parseInline))
      blocks.push({ type: 'table', align, head: head.map(parseInline), rows })
      continue
    }

    const item = line.match(LIST_ITEM)
    if (item && indentOf(line) <= 3) {
      const ordered = /\d/.test(item[2]!)
      const base = indentOf(line)
      const items: ListItem[] = []
      while (i < lines.length) {
        const m = lines[i]!.match(LIST_ITEM)
        if (!m || indentOf(lines[i]!) !== base || /\d/.test(m[2]!) !== ordered) break
        const contentIndent = base + m[2]!.length + 1
        const body = [m[3]!]
        i++
        // Continuation lines and nested blocks: indented deeper than the marker.
        while (i < lines.length && (isBlank(lines[i]) ? indentOf(lines[i + 1] ?? '') > base && !isBlank(lines[i + 1]) : indentOf(lines[i]!) > base)) {
          body.push(lines[i]!.slice(Math.min(contentIndent, indentOf(lines[i]!))))
          i++
        }
        let first = body[0]!
        let checked: boolean | undefined
        const task = first.match(/^\[([ xX])\]\s+(.*)$/)
        if (task) {
          checked = task[1] !== ' '
          first = task[2]!
        }
        // First paragraph of the item is its content; the rest are nested blocks.
        let k = 1
        const para = [first]
        while (k < body.length && !isBlank(body[k]) && !LIST_ITEM.test(body[k]!) && !/^\s*(`{3,}|~{3,}|>|#)/.test(body[k]!)) para.push(body[k++]!.trim())
        items.push({ content: parseInline(para.join('\n')), children: parseBlocks(body.slice(k)), checked })
        // A blank line followed by something that is not the next item ends the list.
        if (isBlank(lines[i]) && !(lines[i + 1] ?? '').match(LIST_ITEM)) break
        while (i < lines.length && isBlank(lines[i]) && (lines[i + 1] ?? '').match(LIST_ITEM)) i++
      }
      blocks.push({ type: 'list', ordered, start: ordered ? parseInt(item[2]!, 10) : 1, items })
      continue
    }

    // Paragraph: until a blank line or the start of another block.
    const para: string[] = []
    while (
      i < lines.length &&
      !isBlank(lines[i]) &&
      !/^ {0,3}(#{1,6}\s|>|`{3,}|~{3,})/.test(lines[i]!) &&
      !(para.length && LIST_ITEM.test(lines[i]!) && indentOf(lines[i]!) <= 3) &&
      !(lines[i]!.includes('|') && TABLE_SEP.test(lines[i + 1] ?? ''))
    ) {
      para.push(lines[i++]!.replace(/^ +/, ''))
    }
    if (!para.length) {
      // Defensive: never loop forever on an unexpected line.
      para.push(lines[i++]!)
    }
    blocks.push({ type: 'p', c: parseInline(para.join('\n')) })
  }
  return blocks
}
