import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// The course screen in the built app: a course opened from the list shows its presentation with
// the topics beside it, then a lesson; modules and the whole topics fold and unfold and stay so
// after a reload; the filter; the lessons before and after; "Concluir aula" with its check and the
// progress; the width of the text kept; the old note address of a lesson leading here; the topics
// as a drawer on a phone; and a walk done with the keyboard alone. Reading writes nothing.

const greeting = /^Bo(m dia|a tarde|a noite)\./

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
    'level: "iniciante"',
    '---',
    'Um curso curto sobre grafos.',
    '',
    '- [[00-boas-vindas|Boas-vindas]]',
    '',
    '## Fundamentos',
    '',
    '- [[01-vertices|Vértices e arestas]]',
    '- [[02-representacao|Representação]]',
    '',
    '## Percursos',
    '',
    '- [[03-largura|Busca em largura]]',
    '- [[04-profundidade|Busca em profundidade]]',
    '',
  ].join('\n'),
  'courses/grafos/00-boas-vindas.md': lesson('00', 'Boas-vindas', 'Bem-vindo ao curso.'),
  'courses/grafos/01-vertices.md': lesson('01', 'Vértices e arestas', 'Um grafo tem vértices.'),
  'courses/grafos/02-representacao.md': lesson('02', 'Representação', 'Listas e matrizes.'),
  'courses/grafos/03-largura.md': lesson('03', 'Busca em largura', 'Uma fila guarda a fronteira.'),
  // 04-profundidade is in the outline but not written yet.
}

async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  // Written behind the app's back, as another program would: the app reads them on a reload.
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

const topics = (page: Page) => page.getByRole('navigation', { name: 'Tópicos do curso' })
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const moduleButton = (page: Page, name: string) =>
  topics(page).getByRole('button', { name: new RegExp(`^${name}\\b`) })

/** The element that has the keyboard: its role-ish tag and its text, for the walk. */
async function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!(element instanceof HTMLElement)) return ''
    const label = element.getAttribute('aria-label') ?? element.textContent
    return `${element.tagName.toLowerCase()} ${label.trim().replace(/\s+/g, ' ')}`
  })
}

/** Presses `key` until the keyboard is on an element matching `wanted` (at most 60 times). */
async function pressUntil(page: Page, key: string, wanted: RegExp): Promise<void> {
  for (let step = 0; step < 60; step++) {
    if (wanted.test(await focused(page))) return
    await page.keyboard.press(key)
  }
  throw new Error(`never reached ${String(wanted)}; last: ${await focused(page)}`)
}

function current(page: Page): Locator {
  return topics(page).locator('[aria-current="page"]')
}

test.describe('the course screen', () => {
  test('from the list to a lesson; folding, filtering, moving on, concluding, the width', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    const before = await vaultFiles(page)

    await page.getByRole('navigation').getByRole('link', { name: 'Cursos' }).first().click()
    await page
      .locator('.crs-card')
      .getByRole('link', { name: /Grafos/ })
      .click()
    await expect(title(page, 'Grafos')).toBeVisible()
    await expect(page).toHaveURL(/#\/courses\/grafos$/)
    await expect(topics(page)).toContainText('0 de 5 aulas')
    // On the presentation the course itself is the current place, and the module of the next
    // lesson is open (Boas-vindas is loose, so no module holds it: all closed).
    await expect(current(page)).toHaveText('Grafos')
    await expect(moduleButton(page, 'Fundamentos')).toHaveAttribute('aria-expanded', 'false')

    await page.getByRole('button', { name: 'Começar o curso' }).click()
    await expect(title(page, 'Boas-vindas')).toBeVisible()
    await expect(page).toHaveURL(/#\/courses\/grafos\/00-boas-vindas$/)
    await expect(page.getByText('Aula 1 de 5')).toBeVisible()
    await expect(current(page)).toContainText('Boas-vindas')

    // ---- Próxima: into Fundamentos, which opens by itself ---------------------------------------
    const foot = page.getByRole('navigation', { name: 'Aula do curso' })
    await foot.getByRole('link', { name: /Próxima/ }).click()
    await expect(title(page, 'Vértices e arestas')).toBeVisible()
    await expect(moduleButton(page, 'Fundamentos')).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('navigation', { name: 'Onde você está' })).toContainText(
      'Fundamentos',
    )
    await foot.getByRole('link', { name: /Anterior/ }).click()
    await expect(title(page, 'Boas-vindas')).toBeVisible()
    await foot.getByRole('link', { name: /Próxima/ }).click()
    await expect(title(page, 'Vértices e arestas')).toBeVisible()

    // ---- conclude: the check, the progress ------------------------------------------------------
    await foot.getByRole('button', { name: 'Concluir aula' }).click()
    await expect(foot.getByRole('status')).toHaveText('Aula concluída')
    await expect(current(page)).toHaveAttribute('data-done', '')
    await expect(topics(page)).toContainText('1 de 5 aulas')
    await expect(moduleButton(page, 'Fundamentos')).toHaveAccessibleName(/1 de 2 aulas concluídas/)
    // Concluding does not move on.
    await expect(title(page, 'Vértices e arestas')).toBeVisible()

    // ---- fold a module and the whole topics; open another; the wide text; reload ------------------
    // On Boas-vindas (before every module), so no module opens by itself after the reload.
    await topics(page)
      .getByRole('link', { name: /Boas-vindas/ })
      .click()
    await expect(title(page, 'Boas-vindas')).toBeVisible()
    await moduleButton(page, 'Fundamentos').click()
    await expect(moduleButton(page, 'Fundamentos')).toHaveAttribute('aria-expanded', 'false')
    await expect(topics(page).getByRole('link', { name: /Representação/ })).toBeHidden()
    await moduleButton(page, 'Percursos').click()
    await expect(moduleButton(page, 'Percursos')).toHaveAttribute('aria-expanded', 'true')
    await expect(topics(page).getByRole('link', { name: 'Busca em largura' })).toBeVisible()
    // The width lives in the course's "⋯" menu.
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await page.getByRole('menuitemradio', { name: /^Ampla/ }).click()
    await expect(page.locator('.crs-reader-column')).toHaveAttribute('data-width', 'wide')
    await page.getByRole('button', { name: 'Recolher tópicos' }).click()
    await expect(topics(page)).toBeHidden()
    await expect(page.getByRole('button', { name: 'Mostrar tópicos' })).toBeFocused()

    await page.reload()
    await expect(title(page, 'Boas-vindas')).toBeVisible()
    await expect(topics(page)).toBeHidden()
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await expect(page.getByRole('menuitemradio', { name: /^Ampla/ })).toBeChecked()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Mostrar tópicos' }).click()
    await expect(topics(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Recolher tópicos' })).toBeFocused()
    await expect(moduleButton(page, 'Fundamentos')).toHaveAttribute('aria-expanded', 'false')
    await expect(moduleButton(page, 'Percursos')).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await page.getByRole('menuitemradio', { name: /^Confortável/ }).click()
    await expect(page.locator('.crs-reader-column')).toHaveAttribute('data-width', 'comfortable')

    // Arriving at a lesson of a closed module opens it.
    await foot.getByRole('link', { name: /Próxima/ }).click()
    await expect(title(page, 'Vértices e arestas')).toBeVisible()
    await expect(moduleButton(page, 'Fundamentos')).toHaveAttribute('aria-expanded', 'true')

    // ---- the filter --------------------------------------------------------------------------
    const filter = topics(page).getByRole('searchbox', { name: 'Filtrar aulas' })
    await filter.fill('busca LARG')
    await expect(topics(page).getByRole('link', { name: 'Busca em largura' })).toBeVisible()
    await expect(topics(page).getByRole('link', { name: /Boas-vindas/ })).toHaveCount(0)
    await expect(topics(page).getByRole('link', { name: /profundidade/ })).toHaveCount(0)
    await filter.fill('árvore')
    await expect(topics(page).getByText('Nenhuma aula com “árvore”.')).toBeVisible()
    await filter.press('Escape')
    await expect(filter).toHaveValue('')
    await expect(topics(page).getByRole('link', { name: /Boas-vindas/ })).toBeVisible()

    // ---- a lesson still to write ---------------------------------------------------------------
    await topics(page)
      .getByRole('link', { name: /Busca em profundidade/ })
      .click()
    await expect(title(page, 'Busca em profundidade')).toBeVisible()
    await expect(page.getByText('Esta aula ainda não foi escrita')).toBeVisible()
    await expect(foot.getByRole('button', { name: 'Concluir aula' })).toHaveCount(0)

    // ---- the old note address of a lesson leads here --------------------------------------------
    await go(page, '#/notes/courses/grafos/03-largura.md')
    await expect(page).toHaveURL(/#\/courses\/grafos\/03-largura$/)
    await expect(title(page, 'Busca em largura')).toBeVisible()
    await expect(page.getByRole('textbox', { name: /Texto da aula Busca em largura/ })).toHaveCount(
      0,
    )
    await expect(
      page.getByRole('document', { name: 'Texto da aula Busca em largura' }),
    ).toContainText('Uma fila guarda a fronteira.')

    // ---- "Abrir no editor de notas" opens the lesson's file there, which stays there --------------
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await page.getByRole('menuitem', { name: 'Abrir no editor de notas' }).click()
    await expect(page).toHaveURL(/#\/notes\/courses\/grafos\/03-largura\.md$/)
    await expect(
      page.getByRole('textbox', { name: /^Texto da nota Busca em largura/ }),
    ).toBeVisible()
    await page.getByRole('link', { name: 'Ler aula' }).click()
    await expect(page).toHaveURL(/#\/courses\/grafos\/03-largura$/)

    // Reading, moving and concluding wrote no lesson and no outline: only the event log changed.
    const after = await vaultFiles(page)
    for (const path of Object.keys(files)) expect(after[path]).toBe(before[path])
  })

  test('a walk with the keyboard alone', async ({ app, browserName }) => {
    test.setTimeout(60_000)
    // WebKit moves to links with Option+Tab (Tab alone skips them, as Safari does by default).
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
    const back = browserName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab'
    const page = await createVault(app)
    await go(page, '#/courses/grafos/00-boas-vindas')
    await expect(title(page, 'Boas-vindas')).toBeVisible()
    await page.getByRole('heading', { level: 1, name: 'Boas-vindas' }).focus()

    // Forward through the text to the next lesson: the keyboard lands on the new title.
    await pressUntil(page, tab, /^a .*Próxima/)
    await page.keyboard.press('Enter')
    await expect(title(page, 'Vértices e arestas')).toBeFocused()

    // Back into the topics: fold Fundamentos, then unfold it, by keyboard.
    await pressUntil(page, back, /^button Fundamentos/)
    await page.keyboard.press('Enter')
    await expect(moduleButton(page, 'Fundamentos')).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Space')
    await expect(moduleButton(page, 'Fundamentos')).toHaveAttribute('aria-expanded', 'true')

    // A lesson chosen in the topics: the keyboard stays there, the lesson changes.
    await pressUntil(page, tab, /^a Representação/)
    await page.keyboard.press('Enter')
    await expect(title(page, 'Representação')).toBeVisible()
    await expect(current(page)).toBeFocused()

    // The filter, then a lesson it leaves.
    await pressUntil(page, back, /^input Filtrar aulas/)
    await page.keyboard.type('largura')
    await pressUntil(page, tab, /^a Busca em largura/)
    await page.keyboard.press('Enter')
    await expect(title(page, 'Busca em largura')).toBeVisible()

    // Folding the topics and bringing them back, by keyboard.
    await pressUntil(page, back, /^button Recolher tópicos/)
    await page.keyboard.press('Enter')
    await expect(topics(page)).toBeHidden()
    await expect(page.getByRole('button', { name: 'Mostrar tópicos' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(topics(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Recolher tópicos' })).toBeFocused()
  })

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } })

    test('the topics are a drawer over the text', async ({ app }) => {
      const page = await createVault(app)
      await go(page, '#/courses/grafos/01-vertices')
      await expect(title(page, 'Vértices e arestas')).toBeVisible()
      await expect(topics(page)).toBeHidden()

      const open = page.getByRole('button', { name: 'Tópicos', exact: true })
      await expect(open).toHaveAttribute('aria-expanded', 'false')
      await open.click()
      const drawer = page.getByRole('dialog', { name: 'Tópicos do curso' })
      await expect(drawer).toBeVisible()
      await expect(open).toHaveAttribute('aria-expanded', 'true')
      // The keyboard goes to the current lesson; Escape closes and gives it back.
      await expect(current(page)).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(drawer).toBeHidden()
      await expect(open).toBeFocused()

      await open.click()
      await drawer.getByRole('link', { name: 'Representação' }).click()
      await expect(drawer).toBeHidden()
      await expect(title(page, 'Representação')).toBeVisible()
      await expect(title(page, 'Representação')).toBeFocused()
      // The mode and the width stay a menu away on a narrow screen, the current ones checked.
      await page.getByRole('button', { name: 'Mais ações do curso' }).click()
      await expect(page.getByRole('menuitemradio', { name: 'Ler', exact: true })).toBeChecked()
      await expect(page.getByRole('menuitemradio', { name: /^Confortável/ })).toBeChecked()
      await page.keyboard.press('Escape')
    })
  })
})
