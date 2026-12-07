'use client'

import { Fragment, useMemo, type ReactNode } from 'react'
import { parseMarkdown, type Block, type Inline } from '@/lib/markdown/parse'

function inline(nodes: Inline[], key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`
    if (typeof n === 'string') return <Fragment key={k}>{n}</Fragment>
    switch (n.t) {
      case 'code':
        // A colour written alone (`#304A37`) shows its swatch.
        return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(n.v.trim()) ? (
          <code key={k} className="md-color">
            <span className="md-swatch" style={{ background: n.v.trim() }} aria-hidden />
            {n.v}
          </code>
        ) : (
          <code key={k}>{n.v}</code>
        )
      case 'b':
        return <strong key={k}>{inline(n.c, k)}</strong>
      case 'i':
        return <em key={k}>{inline(n.c, k)}</em>
      case 's':
        return <del key={k}>{inline(n.c, k)}</del>
      case 'a':
        // target=_blank: the main process opens http(s) links in the system browser.
        return (
          <a key={k} href={n.href} target="_blank" rel="noreferrer">
            {inline(n.c, k)}
          </a>
        )
      case 'br':
        return <br key={k} />
    }
  })
}

function block(b: Block, key: string): ReactNode {
  switch (b.type) {
    case 'p':
      return <p key={key}>{inline(b.c)}</p>
    case 'h': {
      const Tag = `h${Math.min(6, b.level + 2)}` as 'h3' | 'h4' | 'h5' | 'h6'
      return <Tag key={key}>{inline(b.c)}</Tag>
    }
    case 'code':
      return (
        <pre key={key} data-lang={b.lang || undefined}>
          <code>{b.text}</code>
        </pre>
      )
    case 'quote':
      return <blockquote key={key}>{b.blocks.map((c, i) => block(c, `${key}.${i}`))}</blockquote>
    case 'hr':
      return <hr key={key} />
    case 'list': {
      const items = b.items.map((it, i) => (
        <li key={i} className={it.checked !== undefined ? 'task' : undefined}>
          {it.checked !== undefined && <input type="checkbox" checked={it.checked} readOnly tabIndex={-1} />}
          {inline(it.content)}
          {it.children.map((c, j) => block(c, `${key}.${i}.${j}`))}
        </li>
      ))
      return b.ordered ? (
        <ol key={key} start={b.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      )
    }
    case 'table':
      return (
        <div key={key} className="md-table">
          <table>
            <thead>
              <tr>
                {b.head.map((c, i) => (
                  <th key={i} style={{ textAlign: b.align[i] ?? undefined }}>
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} style={{ textAlign: b.align[j] ?? undefined }}>
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

/** Renders Markdown as React elements (no raw HTML). */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text])
  return <div className={className ? `markdown ${className}` : 'markdown'}>{blocks.map((b, i) => block(b, String(i)))}</div>
}
