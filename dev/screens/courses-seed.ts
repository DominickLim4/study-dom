// Synthetic courses for the development screens: one course with modules, lessons done and not,
// a lesson with the three kinds of activity (and a broken block), and a lesson still to write.
// The text is written here for the screens; it is not taken from any course.
import type { VaultFS } from '@/platform/types'
import { appendEvent, newActivityEvent, newLessonDoneEvent } from '@/vault'

export const COURSE_DIR = 'courses/estruturas-de-dados'
export const LESSON_WITH_ACTIVITIES = `${COURSE_DIR}/02-busca-binaria.md`
const DEVICE = 'dev-screens'
const COURSE_ID = 'curso-estruturas'

const course = `---
type: course
id: ${COURSE_ID}
title: Estruturas de dados na prática
level: iniciante
language: pt
origin: { by: generated, at: "2026-11-28" }
---
Um curso curto para quem já programa e quer escolher a estrutura certa: o custo de cada operação, quando usar cada uma e como reconhecer o padrão num problema.

Cada aula tem um exemplo que roda e termina com atividades.

## Fundamentos

- [[01-complexidade|Complexidade em uma página]]
- [[02-busca-binaria|Busca binária]]

## Estruturas

- [[03-heap|Heap e fila de prioridade]]
- [[04-grafos|Grafos: representação]]
`

const lesson1 = `---
type: lesson
id: aula-complexidade
course: ${COURSE_ID}
title: Complexidade em uma página
---
O custo de um algoritmo é medido pelo número de passos em função do tamanho da entrada.

\`\`\`quiz
id: q-complexidade-1
question: Percorrer uma lista uma vez custa quanto?
options: ["O(1)", "O(n)", "O(n²)"]
answer: 1
explanation: Cada elemento é visto uma vez.
\`\`\`
`

const lesson2 = `---
type: lesson
id: aula-busca-binaria
course: ${COURSE_ID}
title: Busca binária
---
A busca binária acha um valor numa lista **ordenada** olhando o meio e descartando metade a cada passo.

\`\`\`py
def busca(xs, alvo):
    lo, hi = 0, len(xs) - 1
    while lo <= hi:
        meio = (lo + hi) // 2
        if xs[meio] == alvo:
            return meio
        if xs[meio] < alvo:
            lo = meio + 1
        else:
            hi = meio - 1
    return -1
\`\`\`

## Atividades

\`\`\`quiz
id: q-busca-1
question: Qual a complexidade da busca binária?
options: ["O(n)", "O(log n)", "O(1)"]
answer: 1
explanation: A cada passo o intervalo cai pela metade.
\`\`\`

\`\`\`exercise
id: e-busca-1
prompt: Devolva o índice de \`alvo\` em \`xs\` (ordenada), ou -1.
lang: js
entry: busca
starter: "function busca(xs, alvo) {\\n  return -1\\n}\\n"
cases: [{ args: [[1, 3, 5, 7], 5], expected: 2 }, { args: [[1, 3], 4], expected: -1 }]
\`\`\`

\`\`\`card
id: c-busca-1
front: O que a busca binária exige da lista?
back: Que esteja ordenada.
\`\`\`

\`\`\`quiz
id: q-busca-quebrado
question: Um bloco sem opções
answer: 0
\`\`\`
`

const lesson3 = `---
type: lesson
id: aula-heap
course: ${COURSE_ID}
title: Heap e fila de prioridade
---
Um heap mantém o menor (ou o maior) elemento sempre no topo.
`

export async function seedCourses(fs: VaultFS): Promise<void> {
  await fs.write(`${COURSE_DIR}/course.md`, course)
  await fs.write(`${COURSE_DIR}/01-complexidade.md`, lesson1)
  await fs.write(LESSON_WITH_ACTIVITIES, lesson2)
  await fs.write(`${COURSE_DIR}/03-heap.md`, lesson3)
  const day = (n: number) => new Date(Date.now() - n * 86_400_000)
  await appendEvent(
    fs,
    DEVICE,
    newLessonDoneEvent({ lesson: 'aula-complexidade', course: COURSE_ID }, DEVICE, day(3)),
  )
  await appendEvent(
    fs,
    DEVICE,
    newActivityEvent(
      { activity: 'q-complexidade-1', lesson: 'aula-complexidade', kind: 'quiz', correct: true },
      DEVICE,
      day(3),
    ),
  )
}

// ---- the course screen: a longer course, with loose lessons, three modules and one to write ----

export const READER_DIR = 'courses/algoritmos-em-grafos'
export const READER_LESSON = '04-busca-em-largura'
const READER_ID = 'curso-grafos'

const readerLessons: { target: string; title: string; module: string | null; body: string }[] = [
  {
    target: '00-boas-vindas',
    title: 'Boas-vindas',
    module: null,
    body: 'Este curso percorre grafos do zero: como representar, como percorrer e como achar caminhos.',
  },
  {
    target: '01-o-que-e-um-grafo',
    title: 'O que é um grafo',
    module: 'Fundamentos',
    body: 'Um grafo é um conjunto de vértices ligados por arestas. Ele modela estradas, amizades e dependências entre tarefas.',
  },
  {
    target: '02-representacao',
    title: 'Lista e matriz de adjacência',
    module: 'Fundamentos',
    body: 'A lista de adjacência guarda, para cada vértice, os vizinhos dele. A matriz guarda um sim ou não para cada par.\n\n| Estrutura | Memória | Vizinhos de v |\n| --- | --- | --- |\n| Lista | O(V + E) | O(grau de v) |\n| Matriz | O(V²) | O(V) |\n',
  },
  {
    target: '03-graus-e-caminhos',
    title: 'Graus, caminhos e ciclos',
    module: 'Fundamentos',
    body: 'O grau de um vértice é o número de arestas que tocam nele. Um caminho é uma sequência de vértices ligados; um ciclo volta ao começo.',
  },
  {
    target: READER_LESSON,
    title: 'Busca em largura',
    module: 'Percursos',
    body: [
      'A busca em largura visita os vértices por camadas: primeiro os vizinhos da origem, depois os vizinhos deles, e assim por diante. Uma fila guarda quem falta visitar, na ordem em que foi descoberto.',
      '',
      'Em um grafo sem pesos, a primeira vez que a busca chega a um vértice é pelo caminho com menos arestas. Por isso ela serve para achar a menor distância em número de passos.',
      '',
      '```js',
      'function largura(adj, origem) {',
      '  const dist = new Map([[origem, 0]])',
      '  const fila = [origem]',
      '  while (fila.length > 0) {',
      '    const v = fila.shift()',
      '    for (const w of adj[v]) {',
      '      if (!dist.has(w)) {',
      '        dist.set(w, dist.get(v) + 1)',
      '        fila.push(w)',
      '      }',
      '    }',
      '  }',
      '  return dist',
      '}',
      '```',
      '',
      '## Atividades',
      '',
      '```quiz',
      'id: q-largura-1',
      'question: Que estrutura guarda os vértices a visitar na busca em largura?',
      'options: ["Pilha", "Fila", "Heap"]',
      'answer: 1',
      'explanation: Quem foi descoberto primeiro é visitado primeiro.',
      '```',
    ].join('\n'),
  },
  {
    target: '05-busca-em-profundidade',
    title: 'Busca em profundidade',
    module: 'Percursos',
    body: 'A busca em profundidade segue um caminho até o fim antes de voltar. Uma pilha (ou a recursão) guarda o caminho.',
  },
  {
    target: '06-ordenacao-topologica',
    title: 'Ordenação topológica',
    module: 'Percursos',
    body: '',
  },
  {
    target: '07-dijkstra',
    title: 'Dijkstra',
    module: 'Caminhos mínimos',
    body: 'Com pesos não negativos, Dijkstra fixa a cada passo o vértice mais próximo ainda não fixado.',
  },
  {
    target: '08-bellman-ford',
    title: 'Bellman-Ford',
    module: 'Caminhos mínimos',
    body: 'Bellman-Ford aceita pesos negativos e acusa ciclos negativos, em O(V·E).',
  },
]

export async function seedCourseReader(fs: VaultFS): Promise<void> {
  const modules: string[] = []
  const outline: string[] = []
  for (const lesson of readerLessons) {
    if (lesson.module !== null && !modules.includes(lesson.module)) {
      modules.push(lesson.module)
      outline.push('', `## ${lesson.module}`, '')
    }
    outline.push(`- [[${lesson.target}|${lesson.title}]]`)
  }
  await fs.write(
    `${READER_DIR}/course.md`,
    [
      '---',
      'type: course',
      `id: ${READER_ID}`,
      'title: Algoritmos em grafos',
      'level: intermediário',
      'language: pt',
      'category: Algoritmos/Grafos',
      '---',
      'Do que é um grafo até caminhos mínimos, com um exemplo que roda em cada aula e perguntas no fim.',
      '',
      'Leve umas duas semanas, uma aula por dia.',
      ...outline,
      '',
    ].join('\n'),
  )
  for (const lesson of readerLessons) {
    if (lesson.body === '') continue
    await fs.write(
      `${READER_DIR}/${lesson.target}.md`,
      `---\ntype: lesson\nid: aula-${lesson.target}\ncourse: ${READER_ID}\ntitle: ${lesson.title}\n---\n${lesson.body}\n`,
    )
  }
  const day = (n: number) => new Date(Date.now() - n * 86_400_000)
  for (const [n, target] of [
    '00-boas-vindas',
    '01-o-que-e-um-grafo',
    '02-representacao',
  ].entries()) {
    await appendEvent(
      fs,
      DEVICE,
      newLessonDoneEvent({ lesson: `aula-${target}`, course: READER_ID }, DEVICE, day(5 - n)),
    )
  }
}
