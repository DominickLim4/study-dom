import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { ACTIVITY_KINDS } from './activity-format'
import { readCourse } from './courses'
import { BUNDLE_END, bundleSeparator } from './package-format'
import { importPackage } from './packages'
import { SOLUTION_LANGS } from './problems'
import { courseFolder, coursePrompt, lessonPrompt, questionsPrompt } from './prompts'
import { readPastedQuestions } from './questions'

const now = new Date('2026-12-01T12:00:00Z')

function exampleOf(prompt: string): string {
  const marker = 'Exemplo de resposta (mostra o formato; o conteúdo é seu):\n\n'
  return prompt.slice(prompt.indexOf(marker) + marker.length)
}

describe('coursePrompt', () => {
  const prompt = coursePrompt({
    topic: 'Heaps e filas de prioridade',
    level: 'iniciante',
    language: 'pt',
    lessons: 6,
    knows: 'arrays e recursão',
    now,
  })

  it('asks for the format the importer reads, from the same names', () => {
    expect(courseFolder('Heaps e filas de prioridade')).toBe('courses/Heaps e filas de prioridade')
    expect(courseFolder('???')).toBe('courses/curso')
    expect(prompt).toContain(bundleSeparator('courses/Heaps e filas de prioridade/course.md'))
    expect(prompt).toContain(BUNDLE_END)
    for (const kind of ACTIVITY_KINDS) expect(prompt).toContain(`\`\`\`${kind}\n`)
    for (const lang of SOLUTION_LANGS) expect(prompt).toContain(`\`\`\`${lang}`)
    expect(prompt).toContain('6 aulas')
    expect(prompt).toContain('arrays e recursão')
    expect(prompt).toContain('Escreva em português.')
    expect(prompt).not.toMatch(/^id:/mu)
    expect(prompt).not.toMatch(/\bIA\b|\bAI\b/u)
    expect(coursePrompt({ topic: 'x', level: 'y', language: 'en', lessons: 0 })).toContain(
      'Escreva em inglês.',
    )
  })

  it('carries an example that the importer takes as it is', async () => {
    const fs = createMemoryVaultFS()
    const result = await importPackage(fs, { kind: 'text', text: exampleOf(prompt) })
    expect(result).toMatchObject({ status: 'imported', notices: [] })
    const course = await readCourse(fs, 'courses/Heaps e filas de prioridade')
    expect(course.issues).toEqual([])
    expect(course.origin).toEqual({ by: 'generated', at: '2026-12-01' })
    expect(course.pending.map((entry) => entry.target)).toEqual([
      '02-heap',
      '03-fila-de-prioridade',
    ])
  })

  it('imports a hand-written reply that follows the example, then a lesson asked for later', async () => {
    const fs = createMemoryVaultFS()
    const reply = `Aqui está:

=== arquivo: courses/Grafos/course.md ===
---
type: course
title: "Grafos"
level: "iniciante"
language: pt
origin: { by: generated, at: "2026-12-01" }
---
Um curso para quem nunca viu grafos.

## Representação

- [[01-o-que-e-um-grafo|O que é um grafo]]
- [[02-listas-de-adjacencia|Listas de adjacência]]

=== arquivo: courses/Grafos/01-o-que-e-um-grafo.md ===
---
type: lesson
title: O que é um grafo
---
Um grafo tem vértices e arestas.

\`\`\`js
console.log([[1, 2], [2, 3]].length)
\`\`\`

## Atividades

\`\`\`quiz
question: Quantas arestas tem um triângulo?
options: ["2", "3", "4"]
answer: 1
explanation: Um triângulo liga três vértices dois a dois.
\`\`\`

\`\`\`exercise
prompt: Conte as arestas da lista.
lang: js
entry: contar
starter: "function contar(arestas) {\\n}\\n"
cases: [{ args: [[[1, 2], [2, 3]]], expected: 2 }]
\`\`\`

\`\`\`card
front: O que é um vértice?
back: Um ponto do grafo.
\`\`\`
=== fim ===
`
    const first = await importPackage(fs, { kind: 'text', text: reply })
    expect(first).toMatchObject({ status: 'imported', groups: [{ outcome: 'created' }] })
    const course = await readCourse(fs, 'courses/Grafos')
    expect(course.issues).toEqual([])
    expect(course.pending.map((entry) => entry.title)).toEqual(['Listas de adjacência'])

    const request = lessonPrompt({
      course: {
        dir: course.dir,
        id: course.id ?? '',
        title: course.title ?? '',
        level: 'iniciante',
      },
      modules: course.modules,
      lessons: course.lessons.map((lesson) => ({
        target: lesson.target,
        module: lesson.module,
        written: lesson.path !== null,
        ...(lesson.title === undefined ? {} : { title: lesson.title }),
      })),
      lesson: '02-listas-de-adjacencia',
    })
    expect(request).toContain('## Representação')
    expect(request).toContain('- 01-o-que-e-um-grafo: O que é um grafo (já escrita)')
    expect(request).toContain('- 02-listas-de-adjacencia: Listas de adjacência  ← esta')
    expect(request).toContain(bundleSeparator('courses/Grafos/02-listas-de-adjacencia.md'))
    expect(request).toContain(`course: ${JSON.stringify(course.id)}`)

    const example = await importPackage(fs, { kind: 'text', text: exampleOf(request) })
    expect(example).toMatchObject({
      status: 'imported',
      groups: [{ kind: 'lessons', to: 'courses/Grafos', outcome: 'added' }],
    })
    expect((await readCourse(fs, 'courses/Grafos')).pending).toEqual([])
  })
})

describe('questionsPrompt', () => {
  it('asks for quiz blocks the paste reader takes, from the same names, without ids', () => {
    const prompt = questionsPrompt({ topic: 'Protocolos TCP e UDP', count: 12, kind: 'both' })
    expect(prompt).toContain('Protocolos TCP e UDP')
    expect(prompt).toContain('12 questões')
    expect(prompt).toContain('```quiz\n')
    expect(prompt).toContain('options: [Certo, Errado]')
    expect(prompt).not.toMatch(/^id:/mu)
    expect(prompt).not.toMatch(/\bIA\b|\bAI\b/u)
    const read = readPastedQuestions(exampleOf(prompt))
    if ('error' in read) throw new Error(read.error)
    expect(read.problems).toEqual([])
    expect(read.questions.length).toBeGreaterThanOrEqual(2)
  })

  it('asks for one kind when one is chosen, and keeps the count in range', () => {
    const choice = questionsPrompt({ topic: 'Heaps', count: 500, kind: 'choice' })
    expect(choice).toContain('40 questões')
    expect(choice).toContain('múltipla escolha')
    expect(choice).not.toContain('Certo, Errado')
    const tf = questionsPrompt({ topic: 'Heaps', count: 0, kind: 'truefalse', knows: 'árvores' })
    expect(tf).toContain('1 questão')
    expect(tf).toContain('certo ou errado')
    expect(tf).toContain('árvores')
  })
})
