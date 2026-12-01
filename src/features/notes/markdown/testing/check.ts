import { getSchema } from '@tiptap/core'
import { parseMarkdown, serializeMarkdown } from '@/features/notes/markdown/codec'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { semanticKey } from '@/features/notes/markdown/semantic'
import { missingOccurrences, normalizeHtml, renderHtml } from './roundtrip'

export type Problem = 'error' | 'unstable' | 'html' | 'passthrough' | 'schema' | 'document'

const schema = getSchema(noteSchemaExtensions())

/** Runs every round-trip property on one body and names the ones that fail. */
export function roundTripProblems(body: string): Problem[] {
  let once: string
  let twice: string
  let doc
  try {
    doc = parseMarkdown(body)
    once = serializeMarkdown(doc)
    twice = serializeMarkdown(parseMarkdown(once))
  } catch {
    return ['error']
  }
  const problems: Problem[] = []
  if (twice !== once) problems.push('unstable')
  if (normalizeHtml(renderHtml(once)) !== normalizeHtml(renderHtml(body))) problems.push('html')
  if (Object.keys(missingOccurrences(body, once)).length > 0) problems.push('passthrough')
  try {
    schema.nodeFromJSON(doc).check()
    // The written Markdown reads back as the same document, not only as the same text.
    if (semanticKey(parseMarkdown(once)) !== semanticKey(doc)) problems.push('document')
  } catch {
    problems.push('schema')
  }
  return problems
}

export function describeFailures(
  cases: { name: string; markdown: string }[],
): { name: string; problems: Problem[] }[] {
  return cases
    .map(({ name, markdown }) => ({ name, problems: roundTripProblems(markdown) }))
    .filter(({ problems }) => problems.length > 0)
}
