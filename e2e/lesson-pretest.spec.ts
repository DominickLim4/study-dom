import type { Page } from '@playwright/test'
import { DEVICE_DEFAULTS, expect, test, vaultFiles, writeVaultFile } from './app/fixtures'

// "Antes de ler" in the built app: a lesson not done that has quizzes opens, in read mode, with up
// to three of them before its text; answering writes nothing to the log; "Ler a aula" and "Pular"
// go on to the text, and the step does not come back on this device; write mode never shows it;
// Configurações › Revisão turns it off.

// The other specs keep the step off (see DEVICE_DEFAULTS); here it starts as on a new device.
test.use({
  device: Object.fromEntries(
    Object.entries(DEVICE_DEFAULTS).filter(([key]) => key !== 'lesson-pretest'),
  ),
})

const greeting = /^Bo(m dia|a tarde|a noite)\./

const quiz = (id: string, question: string) =>
  [
    '```quiz',
    `id: ${id}`,
    `question: ${question}`,
    'options: ["Uma pilha", "Uma fila"]',
    'answer: 1',
    '```',
    '',
  ].join('\n')

const lesson = (target: string, title: string, body: string) =>
  [
    '---',
    'type: lesson',
    `id: l-${target}`,
    'course: c-grafos',
    `title: "${title}"`,
    '---',
    body,
    '',
  ].join('\n')

const files: Record<string, string> = {
  'courses/grafos/course.md': [
    '---',
    'type: course',
    'id: c-grafos',
    'title: "Grafos"',
    '---',
    '- [[01-largura|Busca em largura]]',
    '- [[02-profundidade|Busca em profundidade]]',
    '- [[03-dijkstra|Dijkstra]]',
    '- [[04-texto|Só texto]]',
    '',
  ].join('\n'),
  'courses/grafos/01-largura.md': lesson(
    '01',
    'Busca em largura',
    [
      'Uma fila guarda a fronteira.',
      '',
      quiz('q-01-a', 'O que guarda a fronteira?'),
      quiz('q-01-b', 'E na busca em profundidade?'),
    ].join('\n'),
  ),
  'courses/grafos/02-profundidade.md': lesson(
    '02',
    'Busca em profundidade',
    ['Uma pilha guarda o caminho.', '', quiz('q-02', 'O que guarda o caminho?')].join('\n'),
  ),
  'courses/grafos/03-dijkstra.md': lesson(
    '03',
    'Dijkstra',
    [
      'Uma fila de prioridade escolhe o próximo.',
      '',
      quiz('q-03', 'O que escolhe o próximo?'),
    ].join('\n'),
  ),
  'courses/grafos/04-texto.md': lesson('04', 'Só texto', 'Nenhuma pergunta aqui.'),
}

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

const step = (page: Page) => page.getByRole('region', { name: 'Antes de ler' })
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })

/** The events in the vault's log, as text. */
async function logText(page: Page): Promise<string> {
  const files = await vaultFiles(page)
  return Object.entries(files)
    .filter(([path]) => path.startsWith('.studydom/log/'))
    .map(([, text]) => text)
    .join('\n')
}

test.describe('Antes de ler', () => {
  test('asks before the text, records nothing, and does not ask again', async ({ app }) => {
    test.setTimeout(90_000)
    const { page } = app
    await app.open()
    await createVault(page)

    // ---- a lesson with quizzes, not done: the step comes first --------------------------------
    await go(page, '#/courses/grafos/01-largura')
    await expect(title(page, 'Busca em largura')).toBeVisible()
    await expect(step(page)).toBeVisible()
    await expect(
      step(page).getByText('Tente responder antes de ler: errar agora ajuda a fixar a aula.'),
    ).toBeVisible()
    await expect(page.getByText('Uma fila guarda a fronteira.')).toHaveCount(0)
    // Its "Ler a aula" is the screen's one main action meanwhile.
    await expect(page.getByRole('button', { name: 'Concluir aula' })).toHaveCount(0)
    await expect(step(page).getByText('0 de 2 respondidas')).toBeVisible()

    const first = step(page).getByRole('radiogroup', { name: 'O que guarda a fronteira?' })
    await first.getByRole('radio', { name: 'Uma pilha' }).check()
    await step(page).getByRole('button', { name: 'Verificar' }).first().click()
    await expect(step(page).getByText('Ainda não.')).toBeVisible()
    await expect(step(page).getByText('1 de 2 respondidas')).toBeVisible()

    await step(page).getByRole('button', { name: 'Ler a aula' }).click()
    await expect(step(page)).toHaveCount(0)
    await expect(page.getByText('Uma fila guarda a fronteira.')).toBeVisible()
    await expect(title(page, 'Busca em largura')).toBeFocused()
    await expect(page.getByRole('button', { name: 'Concluir aula' })).toBeVisible()
    // The guess before reading is not a result: nothing in the log.
    expect(await logText(page)).not.toContain('"activity"')

    // ---- seen on this device: straight to the text, also after a reload ----------------------
    await page.reload()
    await expect(page.getByText('Uma fila guarda a fronteira.')).toBeVisible()
    await expect(step(page)).toHaveCount(0)

    // ---- skipped with one click ---------------------------------------------------------------
    await go(page, '#/courses/grafos/02-profundidade')
    await expect(step(page)).toBeVisible()
    await step(page).getByRole('button', { name: 'Pular' }).click()
    await expect(page.getByText('Uma pilha guarda o caminho.')).toBeVisible()
    await go(page, '#/courses/grafos/01-largura')
    await expect(title(page, 'Busca em largura')).toBeVisible()
    await go(page, '#/courses/grafos/02-profundidade')
    await expect(page.getByText('Uma pilha guarda o caminho.')).toBeVisible()
    await expect(step(page)).toHaveCount(0)

    // ---- a lesson without quizzes, and write mode, never show it ------------------------------
    await go(page, '#/courses/grafos/04-texto')
    await expect(page.getByText('Nenhuma pergunta aqui.')).toBeVisible()
    await expect(step(page)).toHaveCount(0)
    await go(page, '#/courses/grafos/03-dijkstra?escrever')
    await expect(page.getByRole('textbox', { name: 'Título da aula' })).toHaveValue('Dijkstra')
    await expect(step(page)).toHaveCount(0)

    // ---- turned off in Configurações › Revisão ------------------------------------------------
    await go(page, '#/configuracoes/revisao')
    const toggle = page.getByRole('switch', { name: 'Perguntar antes da aula' })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await go(page, '#/courses/grafos/03-dijkstra')
    await expect(page.getByText('Uma fila de prioridade escolhe o próximo.')).toBeVisible()
    await expect(step(page)).toHaveCount(0)
  })
})
