import { Fragment, type ReactNode } from 'react'
import { parseInlineMarkdown, type InlineNode } from './inline-markdown'
import './inline-markdown.css'

export interface InlineMarkdownProps {
  /** Text written by someone else: read as inline Markdown, drawn as text, never as HTML. */
  text: string
  /** Opens a link between notes (`beside` with the modifier); without it links show as words. */
  onOpenLink?: (target: string, beside: boolean) => void
}

function render(nodes: InlineNode[], props: InlineMarkdownProps): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.kind) {
      case 'text':
        return <Fragment key={index}>{node.text}</Fragment>
      case 'code':
        return <code key={index}>{node.text}</code>
      case 'strong':
        return <strong key={index}>{render(node.children, props)}</strong>
      case 'em':
        return <em key={index}>{render(node.children, props)}</em>
      case 'link':
        return (
          <Fragment key={index}>
            {render(node.children, props)} <span className="ui-inline-address">({node.href})</span>
          </Fragment>
        )
      case 'wikilink': {
        const open = props.onOpenLink
        if (open === undefined) {
          return (
            <span key={index} className="ui-inline-note">
              {node.label}
            </span>
          )
        }
        return (
          <button
            key={index}
            type="button"
            className="ui-inline-note"
            onClick={(event) => {
              open(node.target, event.metaKey || event.ctrlKey)
            }}
          >
            {node.label}
          </button>
        )
      }
    }
  })
}

/** Short formatted text: emphasis, strong, code, links between notes and plain links. */
export function InlineMarkdown(props: InlineMarkdownProps) {
  return <>{render(parseInlineMarkdown(props.text), props)}</>
}
