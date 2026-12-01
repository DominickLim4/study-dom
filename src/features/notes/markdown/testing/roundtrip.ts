import { Marked, type Token, type Tokens } from 'marked'

// Helpers for the round-trip tests. Nothing here ships in the app bundle.

/** Loads the corpus files, keyed by file name. */
export function loadCorpus(): Record<string, string> {
  const modules = import.meta.glob<string>('../corpus/*.md', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
  const corpus: Record<string, string> = {}
  for (const [path, text] of Object.entries(modules)) {
    corpus[path.slice(path.lastIndexOf('/') + 1)] = text
  }
  return corpus
}

/**
 * The codec only ever receives the body. This minimal split stands in for the vault's frontmatter
 * splitter so the corpus can keep realistic files.
 */
export function bodyOf(file: string): string {
  if (!file.startsWith('---\n')) return file
  const end = file.indexOf('\n---', 4)
  if (end === -1) return file
  const afterFence = file.indexOf('\n', end + 4)
  return afterFence === -1 ? '' : file.slice(afterFence + 1)
}

// An independent renderer: a separate marked instance with no extensions, so it sees the text
// exactly as any CommonMark + GFM reader would.
const reference = new Marked({ gfm: true, async: false })

export function renderHtml(markdown: string): string {
  return reference.parse(markdown, { async: false })
}

/**
 * Collapses whitespace outside <pre> so only meaningful differences remain. The editor stores
 * marks as a set, which makes two things presentation rather than content: the nesting order of
 * bold and italic around the same text (`<strong><em>x</em></strong>` equals
 * `<em><strong>x</strong></em>`), and emphasis nested inside the same emphasis
 * (`<strong>a<strong>b</strong></strong>` equals `<strong>ab</strong>`).
 */
export function normalizeHtml(html: string): string {
  return (
    collapseNestedEmphasis(html)
      .split(/(<pre[\s\S]*?<\/pre>)/)
      .map((part) => (part.startsWith('<pre') ? part : part.replace(/\s+/g, ' ')))
      .join('')
      .replace(/>\s+</g, '><')
      .replace(/\s+</g, '<')
      .replace(/>\s+/g, '>')
      .replace(/<strong><em>([^<]*)<\/em><\/strong>/g, '<em><strong>$1</strong></em>')
      // In loose task items marked puts the checkbox before or inside the paragraph depending on
      // how the item was spaced; the item content is the same.
      .replace(/(<input[^>]*>)<p>/g, '<p>$1')
      .trim()
  )
}

/** Source text of every GFM table, as the independent parser delimits them. */
function tableSources(markdown: string): string[] {
  const sources: string[] = []
  const visit = (tokens: Token[]) => {
    for (const token of tokens) {
      if (token.type === 'table') sources.push(token.raw)
      if ('tokens' in token && Array.isArray(token.tokens)) visit(token.tokens)
      if (token.type === 'list') visit((token as Tokens.List).items)
    }
  }
  visit(reference.lexer(markdown))
  return sources
}

function collapseNestedEmphasis(html: string): string {
  const open: { tag: string; dropped: boolean }[] = []
  return html.replace(/<(\/?)(strong|em|del)>/g, (whole, closing: string, tag: string) => {
    if (closing === '') {
      const dropped = open.some((entry) => entry.tag === tag)
      open.push({ tag, dropped })
      return dropped ? '' : whole
    }
    const index = open.map((entry) => entry.tag).lastIndexOf(tag)
    const [entry] = index === -1 ? [] : open.splice(index, 1)
    return entry?.dropped ? '' : whole
  })
}

/** Syntax the editor does not model and must keep as literal text. */
export const PASSTHROUGH_PATTERNS: Record<string, RegExp> = {
  wikilink: /!?\[\[[^[\]\n]+?\]\]/g,
  htmlComment: /<!--[\s\S]*?-->/g,
  obsidianComment: /%%[\s\S]*?%%/g,
  htmlTag: /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>\n]*)?\/?>/g,
  footnote: /\[\^[^\]\n]+\]:?/g,
  mathBlock: /\$\$(?:(?!\n[ \t]*\n)[\s\S])+?\$\$/g,
  mathInline: /(?<![\\$])\$(?!\$)[^$\n]+?(?<![\\$])\$(?!\$)/g,
  callout: /\[![\w-]+\][+-]?/g,
  tag: /(?<=^|\s)#[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*/gmu,
  fieldBracket: /\[[\w-]+::\s[^\]\n]*\]/g,
  fieldLine: /(?<=^[ \t>|]*)[\p{L}\w][\p{L}\w ]*::[ \t][^|\n]*?(?=[ \t]*(?:\|.*)?$)/gmu,
  fieldAt: /(?<![\w.])@[\w-]+\([^)\n]*\)/g,
  escape: /\\[!-/:-@[-`{-~]/g,
  entity: /&(?:#\d+|#x[\da-f]+|[a-z]+\d*);/gi,
}

export type Occurrences = Record<string, string[]>

/**
 * Occurrences of each passthrough syntax. A multi-line occurrence is compared without what its
 * container adds around line breaks (`> `, list indentation, or table pipes and padding when the
 * lines became table rows), which belongs to the enclosing block rather than to the syntax.
 */
export function passthroughOccurrences(markdown: string): Occurrences {
  const result: Occurrences = {}
  const tables = tableSources(markdown)
  for (const [name, pattern] of Object.entries(PASSTHROUGH_PATTERNS)) {
    const found = (markdown.match(pattern) ?? [])
      // In a table row an unescaped `|` separates cells, so `[[a|b]]` there is not a link.
      .filter(
        (text) =>
          name !== 'wikilink' ||
          !/(^|[^\\])\|/.test(text) ||
          !tables.some((table) => table.includes(text)),
      )
      .map((text) => text.replace(/[ \t|]*\n[ \t>|]*/g, '\n'))
    if (found.length > 0) result[name] = found.sort()
  }
  return result
}

/** Occurrences in `before` that do not appear the same number of times in `after`. */
export function missingOccurrences(before: string, after: string): Occurrences {
  const was = passthroughOccurrences(before)
  const now = passthroughOccurrences(after)
  const missing: Occurrences = {}
  for (const [name, list] of Object.entries(was)) {
    const remaining = [...(now[name] ?? [])]
    const lost: string[] = []
    for (const item of list) {
      const at = remaining.indexOf(item)
      if (at === -1) lost.push(item)
      else remaining.splice(at, 1)
    }
    if (lost.length > 0) missing[name] = lost
  }
  return missing
}

export interface LineChange {
  before: string[]
  after: string[]
}

/** Line diff (LCS) reduced to the changed hunks. */
export function changedHunks(before: string, after: string): LineChange[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  )
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = lcs[i]
      if (!row) continue
      row[j] =
        a[i] === b[j]
          ? (lcs[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(lcs[i + 1]?.[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const hunks: LineChange[] = []
  let current: LineChange | null = null
  let i = 0
  let j = 0
  const flush = () => {
    if (current) hunks.push(current)
    current = null
  }
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush()
      i++
      j++
    } else if (
      j < b.length &&
      (i === a.length || (lcs[i]?.[j + 1] ?? 0) >= (lcs[i + 1]?.[j] ?? 0))
    ) {
      current ??= { before: [], after: [] }
      current.after.push(b[j] ?? '')
      j++
    } else {
      current ??= { before: [], after: [] }
      current.before.push(a[i] ?? '')
      i++
    }
  }
  flush()
  return hunks
}

/** Number of lines that differ between two texts (removed + added). */
export function changedLineCount(before: string, after: string): number {
  return changedHunks(before, after).reduce(
    (sum, hunk) => sum + hunk.before.length + hunk.after.length,
    0,
  )
}

export function formatHunks(hunks: LineChange[]): string {
  return hunks
    .map((hunk) =>
      [...hunk.before.map((line) => `- ${line}`), ...hunk.after.map((line) => `+ ${line}`)].join(
        '\n',
      ),
    )
    .join('\n~\n')
}
