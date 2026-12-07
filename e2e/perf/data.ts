// Made-up vaults for the performance measurements (npm run perf). Nothing here is real data: every
// file comes from a seeded generator, so two runs write the same vault byte for byte.

/** mulberry32: small, seeded, reproducible. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(random: () => number, items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)]
  if (item === undefined) throw new Error('pick from an empty list')
  return item
}

const TOPICS = [
  'Grafos',
  'Árvores',
  'Heaps',
  'Filas',
  'Pilhas',
  'Hashing',
  'Ordenação',
  'Busca binária',
  'Programação dinâmica',
  'Recursão',
  'Revisão espaçada',
  'Concorrência',
  'Redes',
  'Sistemas operacionais',
  'Compiladores',
  'Bancos de dados',
]
const WORDS = (
  'o a de que em para com uma um sobre cada quando então porque estrutura dado vértice aresta ' +
  'custo tempo memória complexidade algoritmo exemplo caso pior melhor médio problema solução ' +
  'chave valor nó filho pai raiz folha caminho ciclo peso fila prioridade pilha lista vetor ' +
  'índice busca inserção remoção balanceamento rotação altura nível prova invariante função ' +
  'revisão estudo resumo exercício questão resposta código teste entrada saída limite'
).split(' ')
const TAGS = ['estudo', 'algoritmos', 'revisao', 'leetcode', 'teoria', 'pratica', 'entrevista']
const CODE = [
  'function dijkstra(grafo, origem) {\n  const dist = new Map()\n  return dist\n}',
  'def busca_binaria(v, alvo):\n    lo, hi = 0, len(v) - 1\n    return -1',
  'const heap = new MinHeap<number>()\nheap.push(3)\nheap.pop()',
]
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const

export type Files = Record<string, string>

function sentenceMaker(random: () => number): () => string {
  return () => {
    const length = 6 + Math.floor(random() * 14)
    const words = Array.from({ length }, () => pick(random, WORDS))
    const text = words.join(' ')
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
  }
}

function day(index: number): string {
  return `2026-12-${String(1 + (index % 28)).padStart(2, '0')}`
}

/**
 * `count` notes under notes/, in folders of about 50 (two levels), sizes from a few hundred
 * bytes to ~25 KB (median ~2.5 KB), each linking to 3–12 others (some to notes that do not
 * exist). About a fifth carry one to three tasks and about one in ten a card.
 */
export function syntheticNotes(count: number, seed = 1): Files {
  const random = seededRandom(seed)
  const sentence = sentenceMaker(random)
  const titles = Array.from(
    { length: count },
    (_, index) => `${pick(random, TOPICS)} ${String(index + 1)}`,
  )
  const folders = Array.from({ length: Math.max(1, Math.ceil(count / 50)) }, (_, index) => {
    const area = TOPICS[index % TOPICS.length] ?? 'Notas'
    return index % 3 === 0 ? `notes/${area}` : `notes/${area}/parte ${String(index)}`
  })
  const paths = titles.map((title, index) => `${folders[index % folders.length] ?? ''}/${title}.md`)
  const files: Files = {}
  titles.forEach((title, index) => {
    const paragraphs = 1 + Math.floor(random() ** 2 * 40)
    const lines = [
      '---',
      `id: 01JE${String(index).padStart(22, '0')}`,
      `created: 2026-0${String(1 + (index % 9))}-1${String(index % 9)}T10:00:00.000Z`,
      `tags: [${pick(random, TAGS)}, ${pick(random, TAGS)}]`,
      '---',
      `# ${title}`,
      '',
    ]
    const linkCount = 3 + Math.floor(random() * 10)
    for (let paragraph = 0; paragraph < paragraphs; paragraph++) {
      if (paragraph % 6 === 5) lines.push(`## ${sentence()}`, '')
      const parts = Array.from({ length: 2 + Math.floor(random() * 4) }, sentence)
      if (paragraph < linkCount) {
        const roll = random()
        const target =
          roll < 0.1
            ? `Tópico inexistente ${String(Math.floor(random() * 50))}`
            : roll < 0.25
              ? (paths[Math.floor(random() * count)] ?? '').replace(/\.md$/u, '')
              : (titles[Math.floor(random() * count)] ?? '')
        parts.splice(1, 0, `Ver [[${target}]].`)
      }
      if (random() < 0.15) parts.push(`#${pick(random, TAGS)}`)
      lines.push(parts.join(' '), '')
      if (random() < 0.08) lines.push('```', pick(random, CODE), '```', '')
    }
    if (random() < 0.2) {
      const tasks = 1 + Math.floor(random() * 3)
      for (let task = 0; task < tasks; task++) {
        const due = random() < 0.5 ? ` @due(${day(index + task)})` : ''
        const done = random() < 0.3 ? 'x' : ' '
        lines.push(`- [${done}] ${sentence()}${due}`)
      }
      lines.push('')
    }
    if (random() < 0.1) {
      lines.push(
        '```card',
        `id: c-${String(index)}`,
        `front: "${sentence()}"`,
        `back: "${sentence()}"`,
        '```',
        '',
      )
    }
    files[paths[index] ?? ''] = lines.join('\n')
  })
  return files
}

/** `count` problems: problem.md, tests.json and, for half of them, a JavaScript solution. */
export function syntheticProblems(count: number, seed = 7): Files {
  const random = seededRandom(seed)
  const sentence = sentenceMaker(random)
  const files: Files = {}
  for (let index = 0; index < count; index++) {
    const slug = `exercicio-${String(index + 1).padStart(3, '0')}`
    const topic = pick(random, TOPICS)
    files[`problems/${slug}/problem.md`] = [
      '---',
      'type: problem',
      `id: 01JF${String(index).padStart(22, '0')}`,
      `created: 2026-11-${String(1 + (index % 28)).padStart(2, '0')}T10:00:00.000Z`,
      `title: "${topic}: exercício ${String(index + 1)}"`,
      `difficulty: ${pick(random, DIFFICULTIES)}`,
      `topics: [${topic.toLowerCase()}]`,
      '---',
      '## Enunciado',
      '',
      `${sentence()} ${sentence()} ${sentence()}`,
      '',
      '## Notas',
      '',
      sentence(),
      '',
    ].join('\n')
    files[`problems/${slug}/tests.json`] = JSON.stringify({
      v: 1,
      entry: 'solve',
      cases: [
        { id: 'c1', args: [[1, 2, 3]], expected: 6 },
        { id: 'c2', args: [[4, 5]], expected: 9 },
      ],
    })
    if (index % 2 === 0) {
      files[`problems/${slug}/solutions/solucao.js`] =
        'function solve(v) {\n  return v.reduce((a, b) => a + b, 0)\n}\n'
    }
  }
  return files
}

/**
 * One note of about `words` words: sections, paragraphs, lists, a code block now and then,
 * links, a few tasks. `marker` is the last word of the note, so a test can tell it is all shown.
 */
export function bigNote(words: number, marker: string, seed = 11, targets: string[] = []): string {
  const random = seededRandom(seed)
  const sentence = sentenceMaker(random)
  const lines = [
    '---',
    `id: 01JG${marker.padStart(22, '0').slice(-22)}`,
    '---',
    `# Nota longa ${marker}`,
    '',
  ]
  let written = 0
  let paragraph = 0
  while (written < words) {
    if (paragraph % 12 === 0) {
      const heading = sentence()
      lines.push(`## ${heading}`, '')
      written += heading.split(' ').length
    }
    if (paragraph % 9 === 4) {
      for (let item = 0; item < 4; item++) {
        const text = sentence()
        lines.push(`- ${text}`)
        written += text.split(' ').length
      }
      lines.push('')
    } else if (paragraph % 37 === 20) {
      lines.push('```js', pick(random, CODE), '```', '')
      written += 12
    } else if (paragraph % 41 === 7) {
      lines.push(`- [ ] ${sentence()} @due(${day(paragraph)})`, '')
      written += 12
    } else {
      const parts = Array.from({ length: 3 + Math.floor(random() * 4) }, sentence)
      if (random() < 0.2 && targets.length > 0)
        parts.splice(1, 0, `Ver [[${pick(random, targets)}]].`)
      const text = parts.join(' ')
      lines.push(text, '')
      written += text.split(' ').length
    }
    paragraph++
  }
  lines.push(`Fim da nota ${marker}.`, '')
  return lines.join('\n')
}

/** The titles of the notes among `files` (their file names without '.md'). */
export function titlesOf(files: Files): string[] {
  return Object.keys(files)
    .filter((path) => path.endsWith('.md'))
    .map((path) => (path.split('/').pop() ?? '').replace(/\.md$/u, ''))
}

/** A short note (a few hundred words) ending with `Fim da nota <marker>.` */
export function shortNote(marker: string, seed = 13): string {
  return bigNote(300, marker, seed)
}

export function wordCount(text: string): number {
  return text.split(/\s+/u).filter((word) => word !== '').length
}

export function bytes(files: Files): number {
  let total = 0
  for (const text of Object.values(files)) total += new TextEncoder().encode(text).length
  return total
}
