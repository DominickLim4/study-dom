import {
  MAX_ROADMAP_NODES,
  slugKey,
  type Roadmap,
  type RoadmapNode,
  type RoadmapResource,
} from './roadmap-format'

// A roadmap asked of a chat (Claude, ChatGPT…) by copy and paste: the request the person copies
// (roadmapPrompt) and the reader of the reply they paste back (parseRoadmapOutline). The format is
// an indented outline, which chats write well; the reader takes it with whatever comes around it
// (chatter, code fences, numbering, bold, tree drawings). Pure text; no network, no YAML.

export interface RoadmapPromptInput {
  /** What the roadmap is about. */
  topic: string
  /** As the person puts it: 'iniciante', 'intermediário'… */
  level: string
  /** The language of the content, as 'pt' or 'en'. */
  language: string
  /** How many main blocks the spine has (2 to 30). */
  blocks: number
  /** 1: blocks and their topics; 2: topics may have subtopics. */
  depth: 1 | 2
  /** What the person already knows, to start from there. */
  knows?: string
}

export const OUTLINE_LIMITS = { minBlocks: 2, maxBlocks: 30 } as const

const LANGUAGE_NAMES: Record<string, string> = { pt: 'português', en: 'inglês' }

/** The example outline the request shows; the reader's tests read it too. */
export const OUTLINE_EXAMPLE = [
  '```roadmap',
  '# Git do zero',
  '> Do primeiro commit ao trabalho em equipe.',
  '',
  '- Fundamentos',
  '  > O que é controle de versão e como o Git guarda o histórico.',
  '  - Instalação e configuração',
  '  - Commits e o histórico',
  '    - Mensagens de commit',
  '  - Documentação oficial [Pro Git](https://git-scm.com/book/pt-br/v2)',
  '- Branches',
  '  > Linhas de trabalho paralelas e como juntá-las.',
  '  - Criar e trocar de branch',
  '  - Merge e conflitos',
  '- Trabalho em equipe',
  '  - Repositórios remotos',
  '  - Pull requests',
  '```',
].join('\n')

/** The request for a roadmap on `input.topic`, in the outline format parseRoadmapOutline reads. */
export function roadmapPrompt(input: RoadmapPromptInput): string {
  const blocks = Math.max(
    OUTLINE_LIMITS.minBlocks,
    Math.min(OUTLINE_LIMITS.maxBlocks, Math.round(input.blocks)),
  )
  const language =
    LANGUAGE_NAMES[input.language.toLowerCase().split('-')[0] ?? ''] ?? input.language
  const knows = input.knows?.trim() ?? ''
  return [
    `Monte um roadmap de estudo sobre: ${input.topic.trim()}.`,
    `Nível: ${input.level.trim()}.`,
    `O que eu já sei: ${knows === '' ? 'não informado' : knows}.`,
    '',
    'Um roadmap é um mapa em árvore: uma sequência de blocos principais, na ordem em que se estuda, e os tópicos de cada bloco.',
    '',
    'Formato da resposta: um único bloco de código ```roadmap com um esboço indentado, assim:',
    '- A primeira linha é "# " seguido do título do roadmap; logo abaixo, uma linha "> " com uma frase sobre ele.',
    `- Cada bloco principal é um item "- Título" sem indentação. Escreva ${String(blocks)} blocos principais, na ordem de estudo.`,
    depth(input.depth),
    '- Uma linha "> " logo abaixo de um item (com a mesma indentação dos tópicos dele) explica o item em uma ou duas frases. Opcional.',
    '- Material de fora vai no fim da linha do item, como [título](https://endereço). Só inclua endereços que você tem certeza de que existem (documentação oficial, livros abertos); no máximo dois por bloco; na dúvida, nenhum.',
    '',
    'Regras:',
    `- Escreva em ${language}.`,
    '- Títulos curtos, de até seis palavras, sem numeração.',
    '- Indentação de dois espaços por nível; nada de tabelas, negrito ou emojis.',
    '- Sem texto antes ou depois do bloco.',
    '',
    'Exemplo (mostra o formato; o conteúdo é seu):',
    '',
    OUTLINE_EXAMPLE,
  ].join('\n')
}

function depth(level: 1 | 2): string {
  return level === 1
    ? '- Os tópicos de um bloco são itens indentados com dois espaços sob ele: de 2 a 6 por bloco. Não escreva subtópicos.'
    : '- Os tópicos de um bloco são itens indentados com dois espaços sob ele: de 2 a 6 por bloco. Um tópico pode ter até 4 subtópicos, indentados com mais dois espaços.'
}

// ---- reading the reply ---------------------------------------------------------------------------

export type OutlineProblemCode =
  /** Nothing in the reply looks like an outline. */
  | 'no-outline'
  /** A line that is not part of the outline (chatter, a table…) was left out. */
  | 'ignored-line'
  /** An address that is not http(s) was left out. */
  | 'bad-address'
  /** More blocks than a roadmap holds: the rest was left out. */
  | 'too-many'
  /** A single item held everything: it became the title, its items the main blocks. */
  | 'root-as-title'

export interface OutlineProblem {
  code: OutlineProblemCode
  /** 1-based line of the reply; 0 for the whole reply. */
  line: number
  /** The line as written, when there is one. */
  text: string
}

export interface RoadmapOutline {
  /** The title the reply gives ('' when none). */
  title: string
  roadmap: Roadmap
  problems: OutlineProblem[]
}

interface OutlineItem {
  title: string
  body: string[]
  resources: RoadmapResource[]
  children: OutlineItem[]
  indent: number
  line: number
}

const FENCE = /^[ \t]*(`{3,}|~{3,})[ \t]*([^\s`]*)[^`]*$/u
const TREE = /^([ \t│|]*)(?:[├└]──?|[├└]─|[|`]--)[ \t─-]*/u
const BULLET =
  /^([ \t]*)(?:[-*+•·◦▪▸►→–—]|\d{1,3}(?:\.\d{1,3})+[.)]?|\d{1,3}[.)]|[a-zA-Z][.)]|[ivxlcIVXLC]{1,6}[.)])[ \t]+/u
const HEADING = /^[ \t]{0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/u
const BOLD_LINE = /^[ \t]*(?:\d{1,3}[.)][ \t]*)?(\*\*|__)(.+?)\1[ \t]*:?[ \t]*$/u
const QUOTE = /^([ \t]*)>[ \t]?(.*)$/u
const LINK =
  /\[([^\]]*)\]\(\s*(?:<([^<>\n]*)>|([^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*))(?:\s+"[^"]*")?\s*\)/gu
const BARE = /\bhttps?:\/\/[^\s)<>\]]+/giu
const PREFIX =
  /^(?:(?:etapa|fase|passo|m[oó]dulo|bloco|parte|n[ií]vel|semana|step|phase|stage|module|part|level|week)[ \t]*\d{1,3}[ \t]*[:.)–—-][ \t]*|\d{1,3}(?:\.\d{1,3})+[.)]?[ \t]+|\d{1,3}[.)][ \t]+)/iu

function columns(prefix: string): number {
  let column = 0
  for (const char of prefix) column = char === '\t' ? column + 4 - (column % 4) : column + 1
  return column
}

/** The candidate text of the reply: the fenced block that looks most like an outline, or all. */
function outlineRegion(lines: readonly string[]): {
  start: number
  lines: string[]
  fenced: boolean
} {
  const blocks: { start: number; lines: string[]; info: string }[] = []
  for (let index = 0; index < lines.length; index++) {
    const open = FENCE.exec(lines[index] ?? '')
    if (open === null) continue
    const marker = open[1] ?? '```'
    const content: string[] = []
    let end = index + 1
    for (; end < lines.length; end++) {
      const close = FENCE.exec(lines[end] ?? '')
      if (close !== null && (close[1] ?? '').startsWith(marker) && (close[2] ?? '') === '') break
      content.push(lines[end] ?? '')
    }
    blocks.push({ start: index + 1, lines: content, info: (open[2] ?? '').toLowerCase() })
    index = end
  }
  const score = (block: { lines: string[]; info: string }) =>
    block.lines.filter((line) => BULLET.test(line) || TREE.test(line)).length +
    (['roadmap', 'outline', 'markdown', 'md', 'text', ''].includes(block.info) ? 0.5 : 0)
  const best = blocks
    .filter((block) => block.lines.some((line) => BULLET.test(line) || TREE.test(line)))
    .sort((a, b) => score(b) - score(a))[0]
  if (best === undefined) return { start: 0, lines: [...lines], fenced: false }
  return { start: best.start, lines: best.lines, fenced: true }
}

function cleanTitle(text: string): string {
  let title = text
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/gu, '$2')
    .replace(/\[\[([^\]]*)\]\]/gu, '$1')
    .replace(/^\[[ xX]\][ \t]+/u, '')
    .trim()
  for (;;) {
    const next = title
      .replace(/^(\*\*|__)(.+)\1$/u, '$2')
      .replace(/^([*_])([^*_].*)\1$/u, '$2')
      .replace(PREFIX, '')
      .replace(/[ \t]*[:：][ \t]*$/u, '')
      .trim()
    if (next === title) return title
    title = next
  }
}

/** An item's line: its title, the text after a dash or a colon, and its resources. */
function readItemText(
  raw: string,
  line: number,
  problems: OutlineProblem[],
): { title: string; body: string; resources: RoadmapResource[] } {
  const resources: RoadmapResource[] = []
  /** Keeps an http(s) address as a resource; another kind is left out (its text stays). */
  const take = (title: string, url: string): boolean => {
    if (/^https?:\/\//iu.test(url)) {
      resources.push({ title: title.trim() === '' ? url : title.trim(), url })
      return true
    }
    problems.push({ code: 'bad-address', line, text: raw })
    return false
  }
  let text = raw.replace(
    LINK,
    (_whole, title: string, wrapped: string | undefined, bare: string | undefined) =>
      take(title, wrapped ?? bare ?? '') ? ' ' : ` ${title} `,
  )
  text = text.replace(BARE, (url: string) => {
    resources.push({ title: url, url })
    return ' '
  })
  text = text.replace(/[ \t]+/gu, ' ').trim()
  let body = ''
  // "**Título**: texto", "Título — texto", "Título - texto": the text explains the item.
  const bold = /^(\*\*|__)(.+?)\1[ \t]*[:：–—-][ \t]*(.+)$/u.exec(text)
  const dash = bold === null ? /^(.+?)[ \t]+[–—-][ \t]+(.+)$/u.exec(text) : null
  if (bold !== null) {
    text = bold[2] ?? ''
    body = bold[3] ?? ''
  } else if (dash !== null && (dash[1] ?? '').length <= 80) {
    text = dash[1] ?? ''
    body = dash[2] ?? ''
  }
  return {
    title: cleanTitle(text)
      .replace(/[ \t]*[–—:-]+$/u, '')
      .trim(),
    body: body.trim(),
    resources,
  }
}

/**
 * Reads a chat's reply as a roadmap draft. Takes the fenced block that looks most like an outline
 * (else the whole reply), and in it: a `# title`, `> ` lines (the description, or an item's text),
 * items in any bullet or numbering, nested by indentation (tree drawings too), and `[title](url)`
 * or bare http(s) addresses as resources. When the outline uses headings for its blocks (`## `,
 * or lines in bold), they are the main blocks and the items under them their topics. Whatever
 * else is in the reply is left out and reported. Never throws.
 */
export function parseRoadmapOutline(reply: string): RoadmapOutline {
  const all = reply
    .replace(/^\uFEFF/u, '')
    .replace(/\r\n?/gu, '\n')
    .split('\n')
  const region = outlineRegion(all)
  const problems: OutlineProblem[] = []
  const lineOf = (index: number) => region.start + index + 1

  const headings = region.lines.filter((line) => {
    const heading = HEADING.exec(line)
    return (heading !== null && (heading[1] ?? '').length >= 2) || BOLD_LINE.test(line)
  }).length
  const headingMode = headings >= 2

  let title = ''
  const description: string[] = []
  const roots: OutlineItem[] = []
  /** Open items, outermost first; a heading block counts as indent -1. */
  let stack: OutlineItem[] = []
  let last: OutlineItem | null = null
  const ignore = (index: number, text: string) => {
    if (text.trim() !== '') problems.push({ code: 'ignored-line', line: lineOf(index), text })
  }

  region.lines.forEach((raw, index) => {
    const line = raw.replace(/\s+$/u, '')
    if (line.trim() === '' || FENCE.test(line) || /^[ \t]*([-*_])([ \t]*\1){2,}[ \t]*$/u.test(line))
      return
    const heading = HEADING.exec(line)
    const bold = heading === null ? BOLD_LINE.exec(line) : null
    if (heading !== null || bold !== null) {
      const level = heading === null ? 2 : (heading[1] ?? '#').length
      const text = cleanTitle(heading?.[2] ?? bold?.[2] ?? '')
      if (headingMode && (level >= 2 || title !== '')) {
        const item = readItemText(text, lineOf(index), problems)
        const block: OutlineItem = {
          ...item,
          body: item.body === '' ? [] : [item.body],
          children: [],
          indent: -1,
          line: lineOf(index),
        }
        roots.push(block)
        stack = [block]
        last = block
      } else if (title === '' && roots.length === 0) title = text
      else ignore(index, raw)
      return
    }
    const quote = QUOTE.exec(line)
    if (quote !== null) {
      const text = (quote[2] ?? '').trim()
      if (text === '') return
      if (last === null) description.push(text)
      else last.body.push(text)
      return
    }
    const tree = TREE.exec(line)
    const bullet = tree === null ? BULLET.exec(line) : null
    if (tree !== null || bullet !== null) {
      const marker = tree ?? bullet
      const indent =
        tree !== null ? columns((tree[1] ?? '').replace(/[│|]/gu, ' ')) : columns(bullet?.[1] ?? '')
      const content = line.slice(marker?.[0].length ?? 0)
      const item = readItemText(content, lineOf(index), problems)
      while (stack.length > 0 && (stack.at(-1)?.indent ?? -1) >= indent) stack.pop()
      const parent = stack.at(-1)
      if (item.title === '') {
        // A line with only an address: a resource of the item above.
        if (parent !== undefined && item.resources.length > 0)
          parent.resources.push(...item.resources)
        else ignore(index, raw)
        return
      }
      const node: OutlineItem = {
        title: item.title,
        body: item.body === '' ? [] : [item.body],
        resources: item.resources,
        children: [],
        indent,
        line: lineOf(index),
      }
      if (parent === undefined) roots.push(node)
      else parent.children.push(node)
      stack.push(node)
      last = node
      return
    }
    // Plain text: an item's text when indented under it (or anywhere in a fenced outline before
    // any item, the description); chatter otherwise.
    const indent = columns(/^[ \t]*/u.exec(line)?.[0] ?? '')
    if (last !== null && indent > Math.max(0, last.indent)) last.body.push(line.trim())
    else if (last === null && region.fenced) {
      // A short first line, before anything else, names the outline (a tree drawing's root).
      const text = line.trim()
      if (title === '' && description.length === 0 && text.length <= 60 && !/[.!?]$/u.test(text)) {
        title = cleanTitle(text)
      } else description.push(text)
    } else ignore(index, raw)
  })

  let mains = roots
  if (!headingMode && title === '' && roots.length === 1 && (roots[0]?.children.length ?? 0) >= 2) {
    const root = roots[0]
    if (root !== undefined) {
      title = root.title
      if (description.length === 0) description.push(...root.body)
      mains = root.children
      problems.push({ code: 'root-as-title', line: root.line, text: root.title })
    }
  }
  if (mains.length === 0) problems.push({ code: 'no-outline', line: 0, text: '' })

  const nodes: RoadmapNode[] = []
  const used = new Set<string>()
  const limit = { cut: false }
  const add = (item: OutlineItem, parent: string | null) => {
    if (nodes.length >= MAX_ROADMAP_NODES) {
      limit.cut = true
      return
    }
    const base = slugKey(item.title)
    let key = base
    for (let number = 2; used.has(key); number++) key = `${base}-${String(number)}`
    used.add(key)
    const node: RoadmapNode = {
      key,
      title: item.title,
      kind: parent === null ? 'main' : 'topic',
      body: item.body.join('\n'),
      links: [],
      resources: item.resources,
    }
    if (parent !== null) node.parent = parent
    nodes.push(node)
    for (const child of item.children) add(child, key)
  }
  for (const main of mains) add(main, null)
  if (limit.cut) problems.push({ code: 'too-many', line: 0, text: '' })

  return {
    title,
    roadmap: { description: description.join('\n'), nodes, edges: [], extraLines: [] },
    problems,
  }
}
