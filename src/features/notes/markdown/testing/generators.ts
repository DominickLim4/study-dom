// Synthetic Markdown cases for the round-trip tests. Nothing here ships in the app bundle.

export interface Case {
  name: string
  markdown: string
}

/** Inline constructs, written as a person would type them outside a table. */
export const INLINE_SNIPPETS: Record<string, string> = {
  wikilink: '[[Nota]]',
  wikilinkAlias: '[[Nota|apelido]]',
  wikilinkHeading: '[[Nota#Título]]',
  wikilinkHeadingAlias: '[[Nota#Título|apelido]]',
  wikilinkFolder: '[[pasta/Nota Longa]]',
  embedDrawing: '![[arquivo.excalidraw]]',
  embedImage: '![[imagem.png]]',
  embedImageSize: '![[imagem.png|300]]',
  adjacentWikilinks: '[[A]][[B]]',
  repeatedWikilinks: '[[A]][[A]]',
  htmlComment: '<!-- comentário -->',
  obsidianComment: '%%oculto *x*, [y] e [[Nota]]%%',
  htmlKbd: '<kbd>K</kbd>',
  htmlSpan: '<span class="x">s</span>',
  htmlBreak: 'a<br>b',
  footnoteRef: 'nota[^1]',
  footnoteNamed: 'nota[^nome-longo]',
  mathInline: '$x^2$',
  mathUnderscore: '$a_i + b_j$',
  mathBackslash: '$\\sum_{i=0}^{n} i$',
  mathDisplayInline: '$$e = mc^2$$',
  calloutMarker: '[!note]',
  tag: '#tag',
  tagNested: '#tag/sub-tag',
  fieldBracket: '[due:: 2026-12-05]',
  fieldAt: '@due(2026-12-05)',
  escapedStar: '\\*lit\\*',
  escapedUnderscore: '\\_lit\\_',
  escapedHash: '\\#',
  escapedBracket: '\\[x\\]',
  escapedBackslash: '\\\\',
  escapedDollar: '\\$5',
  entityNamed: '&copy;',
  entityAmp: '&amp;',
  entityNumeric: '&#x27;',
  codeWithWikilink: '`[[cod]]`',
  codeWithBacktick: '``a ` b``',
  lessThan: 'a < b',
  arrow: 'x -> y',
  ampersand: 'R&D',
  snakeCase: 'nome_de_variavel',
  multiplication: '5 * 3',
  emoji: '👩‍💻 🇧🇷',
  decomposedAccent: 'ação',
  bold: '**negrito**',
  underscoreItalic: '_itálico_',
  strike: '~~risco~~',
  bareUrl: 'https://example.com/a_b',
  angleUrl: '<https://example.com>',
  linkParens: '[link](https://example.com/a_(b))',
  image: '![alt](img.png)',
}

/** Places an inline snippet inside a block. Table cells escape `|` as an author must. */
export const INLINE_CONTEXTS: Record<string, (snippet: string) => string> = {
  paragraph: (s) => `texto ${s} fim`,
  paragraphStart: (s) => `${s} no início`,
  paragraphEnd: (s) => `no fim ${s}`,
  softBreak: (s) => `linha um ${s}\nlinha dois`,
  heading: (s) => `## Título ${s}`,
  bullet: (s) => `- item ${s}`,
  bulletStart: (s) => `- ${s} início`,
  nestedBullet: (s) => `- pai\n  - filho ${s}`,
  ordered: (s) => `1. item ${s}`,
  task: (s) => `- [ ] tarefa ${s}`,
  nestedTask: (s) => `- [ ] pai\n  - [x] filho ${s}`,
  blockquote: (s) => `> citação ${s}`,
  nestedBlockquote: (s) => `> fora\n> > dentro ${s}`,
  callout: (s) => `> [!note] Título\n> corpo ${s}`,
  tableCell: (s) => `| a | b |\n| --- | --- |\n| ${s.replace(/\|/g, '\\|')} | x |`,
  bold: (s) => `**forte ${s}**`,
  italic: (s) => `*leve ${s}*`,
  beforeWikilink: (s) => `${s}[[Vizinho]]`,
  afterWikilink: (s) => `[[Vizinho]]${s}`,
}

export function inlineMatrix(): Case[] {
  const cases: Case[] = []
  for (const [snippetName, snippet] of Object.entries(INLINE_SNIPPETS)) {
    for (const [contextName, place] of Object.entries(INLINE_CONTEXTS)) {
      cases.push({ name: `${snippetName} in ${contextName}`, markdown: `${place(snippet)}\n` })
    }
  }
  return cases
}

/** Block constructs used for adjacency and random documents. */
export const BLOCKS: Record<string, string> = {
  paragraph: 'Um parágrafo com [[Nota]].',
  heading: '## Título',
  setext: 'Título setext\n---',
  bulletDash: '- um\n- dois',
  bulletStar: '* um\n* dois',
  bulletPlus: '+ um\n+ dois',
  orderedDot: '1. um\n2. dois',
  orderedParen: '1) um\n2) dois',
  orderedStart: '3. três\n4. quatro',
  taskList: '- [ ] fazer\n- [x] feito',
  mixedList: '- item\n- [ ] tarefa\n- item',
  looseList: '- um\n\n- dois',
  nestedList: '- pai\n  1. filho\n     - neto',
  multilineTask: '- [ ] tarefa longa\n  que continua',
  orderedTask: '1. [ ] tarefa numerada',
  blockquote: '> citação',
  callout: '> [!tip] Dica\n> conteúdo',
  codeFence: '```js\nconst a = 1\n```',
  codeFenceWithFence: '````md\n```\ninterno\n```\n````',
  tildeFence: '~~~\ntexto\n~~~',
  indentedCode: '    indentado',
  table: '| a | b |\n| --- | --- |\n| 1 | 2 |',
  ruleDash: '---',
  ruleStar: '***',
  htmlComment: '<!-- comentário -->',
  obsidianCommentBlock: '%%\ncomentário com [[Nota]]\n- item\n\n```js\nx\n```\n%%',
  htmlBlock: '<details>\n<summary>Resumo</summary>\n\nConteúdo.\n\n</details>',
  mathBlock: '$$\n\\int_0^1 x\\,dx\n$$',
  footnoteDef: '[^1]: Definição.',
  linkDef: '[ref]: https://example.com',
  embedLine: '![[desenho.excalidraw]]',
  imageLine: '![imagem](img.png)',
  fieldLine: 'campo:: valor',
}

export function blockPairs(): Case[] {
  const cases: Case[] = []
  for (const [aName, a] of Object.entries(BLOCKS)) {
    for (const [bName, b] of Object.entries(BLOCKS)) {
      cases.push({ name: `${aName} + blank + ${bName}`, markdown: `${a}\n\n${b}\n` })
      cases.push({ name: `${aName} + newline + ${bName}`, markdown: `${a}\n${b}\n` })
    }
  }
  return cases
}

/** Deterministic PRNG so failures are reproducible from the seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function randomDocuments(count: number, seed: number): Case[] {
  const random = mulberry32(seed)
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)] as T
  const snippets = Object.values(INLINE_SNIPPETS)
  const contexts = Object.values(INLINE_CONTEXTS)
  const blocks = Object.values(BLOCKS)
  const separators = ['\n\n', '\n\n', '\n\n', '\n\n\n', '\n']
  const cases: Case[] = []
  for (let n = 0; n < count; n++) {
    const parts: string[] = []
    const length = 2 + Math.floor(random() * 6)
    for (let i = 0; i < length; i++) {
      if (random() < 0.6) {
        const inline = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
          pick(snippets),
        ).join(pick([' ', '', ' e ']))
        parts.push(pick(contexts)(inline))
      } else {
        parts.push(pick(blocks))
      }
    }
    let markdown = parts[0] ?? ''
    for (const part of parts.slice(1)) markdown += pick(separators) + part
    cases.push({ name: `random #${String(n)} (seed ${String(seed)})`, markdown: `${markdown}\n` })
  }
  return cases
}
