import { createContext, useContext } from 'react'
import { InlineMarkdown } from '@/ui'

// Text written by someone else (generated content is untrusted): inline Markdown drawn as text,
// never as HTML. Links between notes open through the activity's block (ActivityLinks).

type OpenLink = (target: string, beside: boolean) => void

/** How the links between notes of an activity's text open; set by the block around it. */
export const ActivityLinks = createContext<OpenLink | null>(null)

export function InlineText({ text }: { text: string }) {
  const open = useContext(ActivityLinks)
  return <InlineMarkdown text={text} {...(open === null ? {} : { onOpenLink: open })} />
}
