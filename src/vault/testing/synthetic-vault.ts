import type { VaultPath } from '@/platform/types'
import { pick, seededRandom } from './random'

// A made-up study vault for measuring the index: notes of realistic sizes in nested folders,
// with frontmatter, headings, tags, code blocks and links between them. Nothing here is real data.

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

export interface SyntheticVault {
  files: Record<VaultPath, string>
  notes: number
  bytes: number
}

/**
 * `count` notes spread over folders of about 50, sizes from a few hundred bytes to ~25 KB
 * (median ~2.5 KB), each linking to 3–12 others by name or path, some to notes that do not exist.
 */
export function syntheticVault(count: number, seed = 1): SyntheticVault {
  const random = seededRandom(seed)
  const titles = Array.from(
    { length: count },
    (_, index) => `${pick(random, TOPICS)} ${String(index + 1)}`,
  )
  const folders = Array.from({ length: Math.max(1, Math.ceil(count / 50)) }, (_, index) => {
    const area = TOPICS[index % TOPICS.length] ?? 'Notas'
    return index % 3 === 0 ? `notas/${area}` : `notas/${area}/parte ${String(index)}`
  })
  const paths = titles.map((title, index) => `${folders[index % folders.length] ?? ''}/${title}.md`)
  const sentence = () => {
    const length = 6 + Math.floor(random() * 14)
    const words = Array.from({ length }, () => pick(random, WORDS))
    const text = words.join(' ')
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
  }
  const files: Record<VaultPath, string> = {}
  let bytes = 0
  titles.forEach((_, index) => {
    // Paragraph counts skewed toward short notes, with a long tail.
    const paragraphs = 1 + Math.floor(random() ** 2 * 40)
    const lines = [
      '---',
      `id: 01JE${String(index).padStart(22, '0')}`,
      `created: 2026-0${String(1 + (index % 9))}-1${String(index % 9)}T10:00:00.000Z`,
      `tags: [${pick(random, TAGS)}, ${pick(random, TAGS)}]`,
      '---',
      `# ${titles[index] ?? ''}`,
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
    const text = lines.join('\n')
    files[paths[index] ?? ''] = text
    bytes += new TextEncoder().encode(text).length
  })
  return { files, notes: count, bytes }
}
