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
