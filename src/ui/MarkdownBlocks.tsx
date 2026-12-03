import type { ReactNode } from 'react'
import { InlineMarkdown } from './InlineMarkdown'
import './markdown-blocks.css'

/** A block of a short Markdown text, as MarkdownBlocks draws it. */
export type MarkdownBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'code'; text: string }

const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/u
const BULLET = /^ {0,3}[-*+]\s+(.*)$/u
const NUMBERED = /^ {0,3}\d{1,9}[.)]\s+(.*)$/u
const FENCE = /^ {0,3}(`{3,}|~{3,})/u

/**
 * The blocks of a short Markdown text: headings, paragraphs, lists and fenced code. Enough for a
 * preview of what someone is typing; anything else reads as a paragraph. Never HTML.
 */
export function markdownBlocks(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/gu, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
    paragraph = []
  }
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? ''
    const fence = FENCE.exec(line)
    if (fence !== null) {
      flush()
      const mark = fence[1] ?? '```'
      const code: string[] = []
      at++
      while (at < lines.length && !(lines[at] ?? '').trimStart().startsWith(mark)) {
        code.push(lines[at] ?? '')
        at++
      }
      blocks.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    const heading = HEADING.exec(line)
    if (heading !== null) {
      flush()
      blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' })
      continue
    }
    const bullet = BULLET.exec(line)
    const numbered = bullet === null ? NUMBERED.exec(line) : null
    const item = bullet ?? numbered
    if (item !== null) {
      flush()
      const ordered = numbered !== null
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item[1] ?? '')
      else blocks.push({ kind: 'list', ordered, items: [item[1] ?? ''] })
      continue
    }
    if (line.trim() === '') flush()
    else paragraph.push(line.trim())
  }
  flush()
  return blocks
}

export interface MarkdownBlocksProps {
  text: string
  /** Shown when the text is empty. */
  empty?: ReactNode
}

/** A preview of a short Markdown text, drawn as text nodes. */
export function MarkdownBlocks({ text, empty = null }: MarkdownBlocksProps) {
  const blocks = markdownBlocks(text)
  if (blocks.length === 0) return <div className="ui-markdown">{empty}</div>
  return (
    <div className="ui-markdown">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return (
              <p key={index} className="ui-markdown-heading" data-level={block.level}>
                <InlineMarkdown text={block.text} />
              </p>
            )
          case 'paragraph':
            return (
              <p key={index}>
                <InlineMarkdown text={block.text} />
              </p>
            )
          case 'list': {
            const items = block.items.map((item, at) => (
              <li key={at}>
                <InlineMarkdown text={item} />
              </li>
            ))
            return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>
          }
          case 'code':
            return (
              <pre key={index}>
                <code>{block.text}</code>
              </pre>
            )
        }
      })}
    </div>
  )
}
