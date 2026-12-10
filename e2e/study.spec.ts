import type { Locator, Page } from '@playwright/test'
import { expect, test, writeVaultFile, type AppFixture } from './app/fixtures'
import { pressShortcut } from './app/keys'

// Estudar agora in the built app: from Início, a session made of what the vault has (two new cards,
// the problem of the weakest pattern, the next lesson of the course in progress); the focus timer
// starts with it; each step opens in its own screen while the strip follows the session; a reload
// keeps it; a step is skipped, the lesson is concluded, and the summary says what was done. An
// empty vault gets every step passed by with its reason. No request leaves the app's address.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DEVICE = 'web-aaaaaaaaaaaa'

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

const card = (id: string, front: string) =>
  `\`\`\`card\nid: ${id}\nfront: "${front}"\nback: Verso\n\`\`\`\n\n`

const lesson = (target: string, title: string) =>
  [
    '---',
    'type: lesson',
    `id: l-${target}`,
    'course: c-grafos',
    `title: "${title}"`,
    '---',
    `Texto de ${title}.`,
    '',
  ].join('\n')

async function writeContent(page: Page): Promise<void> {
  await writeVaultFile(
    page,
    'notes/Heaps.md',
    `# Heaps\n\n${card('c-1', 'Um')}${card('c-2', 'Dois')}`,
  )
  await writeVaultFile(
    page,
    'problems/Ilhas/problem.md',
    '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\npatterns: [Grafos]\n---\n## Enunciado\n\nContar as ilhas.\n',
  )
  await writeVaultFile(
    page,
    'courses/grafos/course.md',
    [
      '---',
      'type: course',
      'id: c-grafos',
      'title: "Grafos"',
      '---',
      'Um curso curto.',
      '',
      '- [[00-boas-vindas|Boas-vindas]]',
      '- [[01-vertices|Vértices e arestas]]',
      '',
    ].join('\n'),
  )
  await writeVaultFile(page, 'courses/grafos/00-boas-vindas.md', lesson('00', 'Boas-vindas'))
  await writeVaultFile(page, 'courses/grafos/01-vertices.md', lesson('01', 'Vértices e arestas'))
  // The first lesson was concluded yesterday: the course is in progress.
  const at = new Date(Date.now() - 86_400_000).toISOString()
  const event = {
    v: 1,
    id: '01JC0000000000000000000000',
    at,
    device: DEVICE,
    type: 'lesson-done',
    lesson: 'l-00',
    course: 'c-grafos',
  }
  await writeVaultFile(
    page,
    `.studydom/log/${DEVICE}/${at.slice(0, 7)}.jsonl`,
    `${JSON.stringify(event)}\n`,
  )
}

const strip = (page: Page): Locator => page.getByRole('region', { name: 'Sessão de estudo' })
const current = (page: Page): Locator => strip(page).locator('[aria-current="step"]')

test.describe('estudar agora', () => {
  test('a session from Início: reviews, a problem skipped, a lesson concluded, the summary', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await writeContent(page)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    // ---- the plan --------------------------------------------------------------------------------
    await page.getByRole('link', { name: 'Estudar agora' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Estudar agora' })).toBeVisible()
    await expect(page.locator('.study-lede')).toHaveText(
      '2 revisões, o problema Ilhas e a aula Vértices e arestas, nesta ordem.',
    )
    const steps = page.getByRole('list', { name: 'Etapas' }).getByRole('listitem')
    await expect(steps).toHaveCount(3)
    // No pattern was tried yet: the report cannot name the weakest one, only the problem.
    await expect(steps.nth(1)).toContainText('Ilhas: ainda não tentado.')
    await expect(steps.nth(2)).toContainText('a próxima de Grafos')
    await expect(page.locator('.focus-trigger')).toHaveAttribute(
      'aria-label',
      'Foco: iniciar uma sessão',
    )

    // ---- 1. the reviews, in Revisão, with the focus timer on --------------------------------------
    await page.getByRole('button', { name: 'Começar' }).click()
    const review = page.getByRole('region', { name: 'Sessão de revisão' })
    await expect(review).toBeVisible()
    await expect(strip(page)).toBeVisible()
    await expect(current(page)).toContainText('Revisões')
    await expect(page.locator('.focus-trigger')).not.toHaveAttribute(
      'aria-label',
      'Foco: iniciar uma sessão',
    )
    for (let left = 2; left > 0; left--) {
      await expect(review.locator('.rev-front')).toBeVisible()
      await page.keyboard.press('Space')
      await page.keyboard.press('4')
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeVisible()
    await expect(strip(page)).toContainText('A fila de revisão acabou.')
    await strip(page).getByRole('button', { name: 'Próxima etapa' }).click()

    // ---- 2. the problem, in its workspace; kept across a reload; skipped by keyboard -------------
    await expect(page.getByRole('heading', { level: 1, name: 'Ilhas' }).first()).toBeVisible()
    await expect(current(page)).toContainText('Ilhas')
    await expect(strip(page)).toContainText('Conclua uma tentativa para fechar a etapa.')
    await page.reload()
    await expect(current(page)).toContainText('Ilhas')
    const skip = strip(page).getByRole('button', { name: 'Pular etapa' })
    await skip.focus()
    await page.keyboard.press('Enter')

    // ---- 3. the lesson, on the course screen ----------------------------------------------------
    await expect(page.getByRole('heading', { level: 1, name: 'Vértices e arestas' })).toBeVisible()
    await expect(current(page)).toContainText('Vértices e arestas')
    await page.getByRole('button', { name: 'Concluir aula' }).click()
    await expect(strip(page)).toContainText('Aula concluída.')
    await strip(page).getByRole('button', { name: 'Terminar' }).click()

    // ---- the summary ----------------------------------------------------------------------------
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeVisible()
    await expect(strip(page)).toHaveCount(0)
    const done = page.getByRole('list', { name: 'Etapas' }).getByRole('listitem')
    await expect(done.nth(0)).toContainText('Feita')
    await expect(done.nth(0)).toContainText('2 revisões feitas.')
    await expect(done.nth(1)).toContainText('Pulada')
    await expect(done.nth(2)).toContainText('Feita')
    await expect(page.locator('.study-lede')).toContainText('2 etapas feitas de 3')
    // The session's focus was stopped with it.
    await expect(page.locator('.focus-trigger')).toHaveAttribute(
      'aria-label',
      'Foco: iniciar uma sessão',
    )
    await page.getByRole('button', { name: 'Voltar ao Início' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    expect(outside).toEqual([])
  })

  test('ending the session leaves running a focus it did not start', async ({ app }) => {
    const { page } = app
    await createVault(app)
    await writeContent(page)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await page.getByRole('link', { name: 'Estudar agora' }).click()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(strip(page)).toBeVisible()
    const trigger = page.locator('.focus-trigger')
    await expect(trigger).not.toHaveAttribute('aria-label', 'Foco: iniciar uma sessão')
    // The first step's screen has loaded and taken the keyboard: a panel opened before that
    // would lose the focus to it, and close.
    await expect(page.getByRole('region', { name: 'Sessão de revisão' })).toBeFocused()

    // The session's own focus is stopped by hand, and another one, of 25 minutes, started.
    await trigger.click()
    const panel = page.getByRole('dialog', { name: 'Sessão de foco' })
    await panel.getByRole('button', { name: 'Encerrar' }).click()
    await expect(trigger).toHaveAttribute('aria-label', 'Foco: iniciar uma sessão')
    await panel.getByRole('button', { name: '25 min' }).click()
    await expect(trigger).toHaveAttribute('aria-label', /Foco: faltam/u)

    await strip(page).getByRole('button', { name: 'Encerrar estudo' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-label', /Foco: faltam/u)
  })

  test('the palette opens it, and an empty vault says why each step has nothing', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app)
    await pressShortcut(page, 'Mod+K')
    await page.keyboard.type('Estudar agora')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Estudar agora' })).toBeVisible()
    await expect(page.locator('.study-lede')).toHaveText('Hoje não há nada para montar uma sessão.')
    const steps = page.getByRole('list', { name: 'Etapas' }).getByRole('listitem')
    await expect(steps).toHaveCount(3)
    for (let index = 0; index < 3; index++) {
      await expect(steps.nth(index)).toContainText('Sem nada para fazer')
    }
    await expect(steps.nth(2)).toContainText('Nenhum curso em andamento')
    await expect(page.getByRole('button', { name: 'Começar' })).toHaveCount(0)
  })
})
