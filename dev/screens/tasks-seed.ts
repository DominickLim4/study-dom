// Synthetic notes with tasks for the development screens, dated around the real today so the
// views have something in each group. Invented content only.
import { addDays } from '@/features/tasks/views'
import type { VaultFS } from '@/platform/types'
import { localDate } from '@/vault'

const frontmatter = (id: string) => `---\nid: ${id}\ncreated: 2026-11-20T14:30:00.000Z\n---\n`

export async function seedTasks(fs: VaultFS, now: Date = new Date()): Promise<void> {
  const today = localDate(now)
  const day = (offset: number) => addDays(today, offset)

  await fs.write(
    'notes/estruturas/Heaps.md',
    `${frontmatter('01JDHEAPS')}Um heap binário mantém o menor elemento na raiz.

## Revisão

- [ ] refazer a prova de que construir o heap custa O(n) @due(${day(-3)}) @priority(high)
- [ ] implementar \`heapify\` sem recursão @due(${day(0)}) @priority(medium)
- [x] anotar a diferença entre heap e árvore de busca @done(${day(-2)})
- [ ] comparar com a fila de prioridade da biblioteca padrão @due(${day(2)})
`,
  )
  await fs.write(
    'notes/estruturas/Grafos.md',
    `${frontmatter('01JDGRAFOS')}Um grafo é um conjunto de vértices ligados por arestas.

- [ ] revisar BFS e DFS @due(${day(0)}) @priority(high)
  - [x] desenhar as camadas da BFS num exemplo @done(${day(-1)})
  - [ ] escrever a DFS iterativa com pilha @due(${day(1)})
- [ ] estudar Dijkstra com pesos negativos (e por que falha) @due(${day(-1)})
- [ ] ler sobre ordenação topológica @due(${day(5)}) @priority(low)
- [x] lista de adjacência vs. matriz @done(${day(-4)})
- [x] grafo bipartido por coloração @done(${day(-4)})
`,
  )
  await fs.write(
    'notes/Plano da semana.md',
    `${frontmatter('01JDPLANO')}O que entra nesta semana de estudo.

- [ ] resolver três problemas de programação dinâmica @due(${day(0)})
- [ ] organizar as notas de complexidade
- [ ] reservar uma tarde para revisar heaps e grafos @due(${day(9)}) @priority(medium)
- [ ] ler o capítulo de hashing com calma, anotando as dúvidas sobre endereçamento aberto e encadeamento separado
`,
  )
  await fs.write(
    `daily/${today}.md`,
    `${frontmatter('01JDDAILY')}- [ ] responder as dúvidas da monitoria @due(${day(0)}) @priority(low)
`,
  )
}

/** Notes without a single task. */
export async function seedNotesWithoutTasks(fs: VaultFS): Promise<void> {
  await fs.write(
    'notes/estruturas/Pilhas.md',
    `${frontmatter('01JDPILHAS')}Uma pilha guarda o último elemento no topo.\n`,
  )
  await fs.write(
    'notes/Hashing.md',
    `${frontmatter('01JDHASH')}Tabelas de espalhamento com endereçamento aberto.\n`,
  )
}
