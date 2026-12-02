// Synthetic material for the review screens: notes with cards (one id written in two notes, one
// broken block), a problem solved long ago (due again), and, for "nothing today", reviews in the
// log that push every card into the future. Written here for the screens.
import type { VaultFS } from '@/platform/types'
import { appendEvent, createProblem, newAttemptEvent, newReviewEvent } from '@/vault'

const DEVICE = 'dev-screens'

const GRAPHS = `# Grafos para revisar

\`\`\`card
id: c-bfs
front: Que estrutura a busca em largura usa para saber quem visitar depois?
back: Uma fila. Os vértices entram na ordem em que são descobertos, por camadas.
\`\`\`

\`\`\`card
id: c-dijkstra
front: Por que o Dijkstra falha com pesos negativos?
back: Ele fecha um vértice assim que o tira do heap; uma aresta negativa depois poderia baratear um caminho já fechado.
\`\`\`

\`\`\`card
id: c-heap
front: Custo de inserir num heap binário?
back: "O(log n): o novo elemento sobe no máximo a altura da árvore."
\`\`\`

\`\`\`card
id: c-quebrado
front: Um cartão sem verso
\`\`\`
`

const HEAPS = `# Heaps

\`\`\`card
id: c-heap
front: Custo de inserir num heap binário?
back: O(log n).
\`\`\`
`

export async function seedCards(fs: VaultFS): Promise<void> {
  await fs.write('notes/Grafos para revisar.md', GRAPHS)
  await fs.write('notes/Heaps.md', HEAPS)
}

/** A problem solved forty days ago: due again today. */
export async function seedDueProblem(fs: VaultFS, now: Date = new Date()): Promise<void> {
  const created = await createProblem(
    fs,
    { title: 'Ilhas', topics: ['grafos'], entry: 'ilhas' },
    now,
  )
  await appendEvent(
    fs,
    DEVICE,
    newAttemptEvent(
      {
        problem: created.id,
        solution: 'solucao.js',
        lang: 'js',
        passed: 3,
        total: 3,
        durationMs: 900_000,
      },
      DEVICE,
      new Date(now.getTime() - 40 * 86_400_000),
    ),
  )
}

/** Every card reviewed "fácil" yesterday: nothing due today, the next ones in a few days. */
export async function seedReviewedYesterday(fs: VaultFS, now: Date = new Date()): Promise<void> {
  const yesterday = new Date(now.getTime() - 86_400_000)
  for (const id of ['c-bfs', 'c-dijkstra', 'c-heap']) {
    await appendEvent(
      fs,
      DEVICE,
      newReviewEvent({ item: id, kind: 'card', rating: 4 }, DEVICE, yesterday),
    )
  }
}
