import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, type AppFixture } from './app/fixtures'

// Courses in the built app, on real browser storage: a course asked of an assistant and pasted
// back (a cut-off reply first, refused), its outline, a lesson with a quiz answered wrong then
// right and an exercise solved in the isolated runner, the lesson concluded and counted in the
// list, the pending lesson asked for and imported, the same reply again reported as already there,
// the lesson file untouched by reading and answering, and no request leaving the app's address.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const COURSE_REPLY = `=== arquivo: courses/grafos/course.md ===
---
type: course
title: "Grafos"
level: "iniciante"
language: pt
origin: { by: generated, at: "2026-12-01" }
---
Um curso curto sobre grafos: o que são e como percorrê-los.

## Fundamentos

- [[01-introducao|Introdução aos grafos]]
- [[02-busca-em-largura|Busca em largura]]
=== arquivo: courses/grafos/01-introducao.md ===
---
type: lesson
title: "Introdução aos grafos"
---
Um grafo é um conjunto de vértices ligados por arestas.

## Atividades

\`\`\`quiz
question: Do que um grafo é feito?
options: ["Só de vértices", "Vértices e arestas", "Só de listas"]
answer: 1
explanation: Arestas ligam pares de vértices.
\`\`\`

\`\`\`exercise
prompt: Devolva o número de arestas de uma lista de adjacência não dirigida.
lang: js
entry: arestas
starter: "function arestas(adj) {\\n  return 0\\n}\\n"
cases: [{ args: [[[1], [0, 2], [1]]], expected: 2 }, { args: [[[]]], expected: 0 }]
\`\`\`

\`\`\`card
front: O que é um grafo?
back: Vértices ligados por arestas.
\`\`\`
=== fim ===
`

function lessonReply(courseId: string): string {
  return `=== arquivo: courses/grafos/02-busca-em-largura.md ===
---
type: lesson
course: "${courseId}"
title: "Busca em largura"
---
A busca em largura visita os vértices por camadas, usando uma fila.

## Atividades

\`\`\`quiz
question: Que estrutura a busca em largura usa?
options: ["Pilha", "Fila"]
answer: 1
\`\`\`
=== fim ===
`
}

const SOLUTION = 'function arestas(adj) {\n  return adj.reduce((n, xs) => n + xs.length, 0) / 2\n}'

/** Every request that leaves the app's own address. */
function outsideRequests(app: AppFixture): string[] {
  const outside: string[] = []
  app.context.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('data:') || url.startsWith('blob:')) return
    if (new URL(url).origin !== app.server.origin) outside.push(url)
  })
  return outside
}

async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Começar' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function goToCourses(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: 'Cursos' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toBeVisible()
}

/** Puts `text` in a field as a paste does: all at once. */
async function paste(field: Locator, text: string): Promise<void> {
  await field.fill(text)
}

/** Replaces the exercise editor's text, as a paste would. */
async function writeCode(page: Page, block: Locator, code: string): Promise<void> {
  const editor = block.locator('.cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText(code)
  await expect(block.locator('.cm-line')).toHaveText(code.split('\n'))
}

function lessonFile(files: Record<string, string>, name: string): string | undefined {
  return Object.entries(files).find(([path]) => path === `courses/grafos/${name}`)?.[1]
}

test.describe('courses', () => {
  test('a course pasted back, studied, concluded, and its pending lesson imported', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await goToCourses(page)
    await expect(page.getByText(/Nenhum curso ainda/)).toBeVisible()

    // ---- Novo curso: the form, the request, the reply -------------------------------------------
    await page.getByRole('button', { name: 'Novo curso' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Novo curso' })
    await dialog.getByRole('radio', { name: 'Gerar com uma IA' }).check()
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await dialog.getByLabel('Assunto').fill('Grafos')
    await dialog.getByLabel('Número de aulas').fill('2')
    await dialog.getByRole('textbox', { name: /O que eu já sei/ }).fill('listas e filas')
    await dialog.getByRole('button', { name: 'Montar o pedido' }).click()
    const request = dialog.getByLabel('Pedido para a IA')
    await expect(request).toHaveValue(/Escreva um curso curto sobre: Grafos\./)
    await expect(request).toHaveValue(/O que eu já sei: listas e filas\./)
    await dialog.getByRole('button', { name: 'Colar a resposta' }).click()

    // A reply cut off before its end line is refused, saying why; nothing is written.
    const reply = dialog.getByLabel('Resposta da IA')
    await paste(reply, COURSE_REPLY.replace('=== fim ===\n', ''))
    await expect(dialog.getByText(/A resposta parece cortada/)).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Importar' })).toBeDisabled()
    // A broken reply (a file outside courses/) is refused too, naming the file.
    await paste(reply, COURSE_REPLY.replace('courses/grafos/01-introducao.md', 'notas/aula.md'))
    await expect(dialog.getByText('Isto não pode ser importado. Nada foi gravado.')).toBeVisible()
    await expect(dialog.getByText(/notas\/aula\.md/).first()).toBeVisible()
    expect(Object.keys(await vaultFiles(page)).some((path) => path.startsWith('courses/'))).toBe(
      false,
    )

    await paste(reply, COURSE_REPLY)
    await expect(dialog.getByText(/Pronto para importar/)).toBeVisible()
    await expect(dialog.getByText('courses/grafos', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Importar' }).click()
    await expect(dialog.getByText('Importado.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Abrir o curso' }).click()
    await expect(dialog).toBeHidden()

    // ---- the course: outline with the pending lesson --------------------------------------------
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos' })).toBeVisible()
    const lessons = page.locator('.crs-lesson')
    await expect(lessons).toHaveCount(2)
    await expect(lessons.nth(1)).toContainText('a gerar')
    const imported = await vaultFiles(page)
    const lessonBefore = lessonFile(imported, '01-introducao.md')
    expect(lessonBefore).toMatch(/\nid: /)

    // ---- the lesson, on the course's screen: quiz wrong then right, exercise solved -------------
    await lessons.nth(0).getByRole('link', { name: 'Introdução aos grafos' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Introdução aos grafos' }),
    ).toBeVisible()
    await expect(page).toHaveURL(/#\/courses\/grafos\/01-introducao$/)
    await expect(page.getByText('Aula 1 de 2')).toBeVisible()
    await expect(
      page
        .getByRole('navigation', { name: 'Onde você está' })
        .getByRole('link', { name: 'Grafos' }),
    ).toBeVisible()
    const bar = page.getByRole('navigation', { name: 'Aula do curso' }).first()

    const quiz = page.locator('.crs-act[data-kind="quiz"]')
    await quiz.getByRole('radio', { name: 'Só de vértices' }).check()
    await quiz.getByRole('button', { name: 'Verificar' }).click()
    await expect(quiz.getByText('Ainda não.')).toBeVisible()
    await expect(quiz.getByText('Arestas ligam pares de vértices.')).toBeVisible()
    await quiz.getByRole('button', { name: 'Tentar de novo' }).click()
    await quiz.getByRole('radio', { name: 'Vértices e arestas' }).check()
    await quiz.getByRole('button', { name: 'Verificar' }).click()
    await expect(quiz.getByText('Certo.')).toBeVisible()

    const exercise = page.locator('.crs-act[data-kind="exercise"]')
    await expect(exercise.locator('.cm-content')).toBeVisible()
    await exercise.getByRole('button', { name: 'Executar' }).click()
    await expect(exercise.locator('.crs-act-verdict')).toContainText('1 de 2 casos passaram')
    await writeCode(page, exercise, SOLUTION)
    await exercise.getByRole('button', { name: 'Executar' }).click()
    await expect(exercise.locator('.crs-act-verdict')).toContainText('Todos os 2 casos passaram.')

    const card = page.locator('.crs-act[data-kind="card"]')
    await card.getByRole('button', { name: 'Mostrar resposta' }).click()
    await expect(card.getByText('Vértices ligados por arestas.')).toBeVisible()

    // Answers are events in the log: two quiz checks and the exercise that passed.
    await expect
      .poll(async () => {
        const files = await vaultFiles(page)
        const log = Object.entries(files).find(([path]) => path.startsWith('.studydom/log/'))?.[1]
        return (log ?? '').split('\n').filter((line) => line.includes('"type":"activity"')).length
      })
      .toBe(3)

    // ---- conclude: the list counts it -----------------------------------------------------------
    await bar.getByRole('button', { name: 'Concluir aula' }).click()
    await expect(bar.getByRole('status')).toHaveText('Aula concluída')
    // The lesson file was read, answered and concluded, never written.
    expect(lessonFile(await vaultFiles(page), '01-introducao.md')).toBe(lessonBefore)

    await goToCourses(page)
    const row = page.locator('.crs-card').filter({ hasText: 'Grafos' })
    await expect(row).toContainText('1 de 2 aulas')
    await expect(row).toContainText('1 aula a gerar')

    // ---- the pending lesson: request, reply, import ---------------------------------------------
    await row.getByRole('button', { name: 'Mais ações de Grafos' }).click()
    await page.getByRole('menuitem', { name: 'Gerar a próxima aula' }).click()
    const generate = page.getByRole('dialog', { name: /Gerar a aula/ })
    const lessonRequest = generate.getByLabel('Pedido para a IA')
    await expect(lessonRequest).toHaveValue(/Busca em largura/)
    const courseId = /course: "([^"]+)"/.exec(await lessonRequest.inputValue())?.[1]
    expect(courseId).toBeDefined()
    await generate.getByRole('button', { name: 'Colar a resposta' }).click()
    await paste(generate.getByLabel('Resposta da IA'), lessonReply(courseId ?? ''))
    await expect(generate.getByText(/Pronto para importar/)).toBeVisible()
    await generate.getByRole('button', { name: 'Importar' }).click()
    await expect(generate.getByText('Importado.')).toBeVisible()
    await generate.getByRole('button', { name: 'Abrir a aula' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Busca em largura' })).toBeVisible()
    await expect(page.getByText('Aula 2 de 2')).toBeVisible()
    await expect(
      page.getByRole('document', { name: 'Texto da aula Busca em largura' }),
    ).toContainText('camadas')

    // ---- the same reply again: already there ----------------------------------------------------
    await goToCourses(page)
    await page.getByRole('button', { name: 'Mais ações de Cursos' }).click()
    await page.getByRole('menuitem', { name: 'Importar curso…' }).click()
    const importer = page.getByRole('dialog', { name: 'Importar cursos e problemas' })
    await paste(importer.getByLabel('Texto colado'), lessonReply(courseId ?? ''))
    await expect(importer.getByText(/já está guardado aqui, exatamente assim/)).toBeVisible()
    await expect(importer.getByRole('button', { name: 'Importar' })).toBeDisabled()
    await importer.getByRole('button', { name: 'Fechar', exact: true }).first().click()
    await expect(importer).toBeHidden()

    // Opening the lesson again, for reading and then for editing, leaves its bytes as they were.
    await page
      .locator('.crs-card')
      .getByRole('link', { name: /Grafos/ })
      .click()
    await page.locator('.crs-lesson').nth(0).getByRole('link').click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Introdução aos grafos' }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await page.getByRole('menuitem', { name: 'Abrir no editor de notas' }).click()
    await expect(
      page.getByRole('textbox', { name: /^Texto da nota Introdução aos grafos/ }),
    ).toBeVisible()
    await page.getByTitle('Fechar Introdução aos grafos').click()
    await expect(
      page.locator('.note-tab').filter({ hasText: 'Introdução aos grafos' }),
    ).toHaveCount(0)
    expect(lessonFile(await vaultFiles(page), '01-introducao.md')).toBe(lessonBefore)

    expect(outside).toEqual([])
  })
})
