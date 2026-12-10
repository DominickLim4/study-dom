import type { Page } from '@playwright/test'
import {
  expect,
  readDeviceValue,
  test,
  vaultFiles,
  writeVaultFile,
  type AppFixture,
} from './app/fixtures'

// The Cursos list in the built app: "Continuar de onde parei" names the course touched last and
// where to go on (the next lesson, or "Onde parou" for a lesson opened ahead of it), a course
// with no lessons never takes its place; the filter and the order are kept on the device, the
// order narrows nothing; a search that finds nothing offers "Mostrar todos", also on a
// category's page; a section closed stays closed; "Mover para categoria…" gives the keyboard
// back to the card's "⋯" once it has moved.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DEVICE = 'web-dddddddddddd'

const lesson = (course: string, id: string, title: string) =>
  `---\ntype: lesson\nid: ${id}\ncourse: ${course}\ntitle: "${title}"\n---\nTexto de ${title}.\n`

const done = (n: number, course: string, lessonId: string, at: string) =>
  JSON.stringify({
    v: 1,
    device: DEVICE,
    id: `01JE${String(n).padStart(22, '0')}`,
    at,
    type: 'lesson-done',
    lesson: lessonId,
    course,
  })

const files: Record<string, string> = {
  'courses/grafos/course.md':
    '---\ntype: course\nid: c-grafos\ntitle: "Grafos"\ncategory: "Algoritmos"\n---\nUm curso.\n\n## Base\n\n- [[01-vertices|Vértices]]\n- [[02-arestas|Arestas]]\n\n## Busca\n\n- [[03-bfs|BFS]]\n- [[04-dfs|DFS]]\n- [[05-dijkstra|Dijkstra]]\n',
  'courses/grafos/01-vertices.md': lesson('c-grafos', 'l-g1', 'Vértices'),
  'courses/grafos/02-arestas.md': lesson('c-grafos', 'l-g2', 'Arestas'),
  'courses/grafos/03-bfs.md': lesson('c-grafos', 'l-g3', 'BFS'),
  'courses/grafos/04-dfs.md': lesson('c-grafos', 'l-g4', 'DFS'),
  'courses/ordenacao/course.md':
    '---\ntype: course\nid: c-ord\ntitle: "Ordenação"\ncategory: "Algoritmos"\n---\n- [[01-bolha|Bolha]]\n',
  'courses/ordenacao/01-bolha.md': lesson('c-ord', 'l-o1', 'Bolha'),
  'courses/redes/course.md':
    '---\ntype: course\nid: c-redes\ntitle: "Redes"\ncategory: "Computação"\n---\n- [[01-camadas|Camadas]]\n- [[02-tcp|TCP]]\n',
  'courses/redes/01-camadas.md': lesson('c-redes', 'l-r1', 'Camadas'),
  'courses/redes/02-tcp.md': lesson('c-redes', 'l-r2', 'TCP'),
  'courses/sql/course.md':
    '---\ntype: course\nid: c-sql\ntitle: "SQL"\ncategory: "Computação"\n---\n- [[01-select|SELECT]]\n- [[02-join|JOIN]]\n',
  'courses/sql/01-select.md': lesson('c-sql', 'l-s1', 'SELECT'),
  'courses/sql/02-join.md': lesson('c-sql', 'l-s2', 'JOIN'),
  'courses/vazio/course.md': '---\ntype: course\nid: c-vazio\ntitle: "Vazio"\n---\nSem aulas.\n',
  [`.studydom/log/${DEVICE}/2026-12.jsonl`]: [
    done(1, 'c-grafos', 'l-g1', '2026-12-05T10:00:00.000Z'),
    done(2, 'c-ord', 'l-o1', '2026-11-10T10:00:00.000Z'),
    done(3, 'c-sql', 'l-s1', '2026-11-20T10:00:00.000Z'),
    '',
  ].join('\n'),
}

async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

/** The open vault's id, which keys what the device keeps of it. */
async function vaultId(page: Page): Promise<string> {
  const record = (await vaultFiles(page))['.studydom/vault.json'] ?? ''
  return (JSON.parse(record.slice(record.indexOf(' ') + 1)) as { vaultId: string }).vaultId
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((to) => {
    location.hash = to
  }, hash)
}

async function courses(page: Page): Promise<void> {
  await go(page, '#/courses')
  await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toBeVisible()
  await expect(page.locator('.crs-card').first()).toBeVisible()
}

const resume = (page: Page) => page.getByRole('region', { name: 'Continuar de onde parei' })
const card = (page: Page, title: string) => page.locator('.crs-card').filter({ hasText: title })
const tools = (page: Page) => page.getByRole('group', { name: 'Organizar os cursos' })

test.describe('the list of courses', () => {
  test.beforeEach(async ({ app }) => {
    await app.page.setViewportSize({ width: 1440, height: 900 })
  })

  test('"Continuar de onde parei": the course touched last, its next lesson, and where you stopped', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    await courses(page)
    await expect(resume(page)).toContainText('Grafos')
    await expect(resume(page)).toContainText('Próxima aula: Arestas, no módulo Base')
    await expect(resume(page).getByRole('list', { name: 'Outros cursos em andamento' })).toHaveText(
      /SQL/u,
    )
    // "Continuar" is the screen's one main action; "Novo curso" steps back.
    await expect(page.getByRole('button', { name: 'Novo curso' })).toHaveAttribute(
      'data-variant',
      'secondary',
    )
    await resume(page).getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Arestas' })).toBeVisible()

    // A lesson opened ahead of the next one is where you stopped, not the next lesson.
    await go(page, '#/courses/grafos/04-dfs')
    await expect(page.getByRole('heading', { level: 1, name: 'DFS' })).toBeVisible()
    await courses(page)
    await expect(resume(page)).toContainText('Onde parou: DFS, no módulo Busca')
    await expect(card(page, 'Grafos')).toContainText('Onde parou: DFS')
    await go(page, '#/courses/grafos')
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos' })).toBeVisible()
    await expect(page.locator('.crs-overview-next-title')).toHaveText(
      'Onde parou: DFS, no módulo Busca',
    )
    // The outline still marks the next lesson in order.
    await expect(page.locator('.crs-lesson[data-next]')).toContainText('Arestas')
    await page.getByRole('button', { name: 'Continuar de onde parou' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'DFS' })).toBeVisible()

    // A course with no lessons, opened, never takes the place of "Continuar".
    await go(page, '#/courses/vazio')
    await expect(page.getByRole('heading', { level: 1, name: 'Vazio' })).toBeVisible()
    await courses(page)
    await expect(resume(page)).toContainText('Grafos')
    await expect(resume(page)).not.toContainText('Vazio')
    await expect(card(page, 'Vazio')).toHaveAttribute('data-state', 'new')
  })

  test('the filter and the order are kept on this device; the order hides no section; nothing found offers "Mostrar todos"', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    await courses(page)
    const sections = page.locator('.crs-list').getByRole('heading', { level: 2 })
    await expect(sections).toHaveText([/^Algoritmos/u, /^Computação/u, /^Sem categoria/u])

    // The order only moves the cards: every section stays.
    await tools(page).getByRole('button', { name: 'Ordem: Mexidos por último' }).click()
    await page.getByRole('menuitemradio', { name: 'Nome' }).click()
    await expect(tools(page).getByRole('button', { name: 'Ordem: Nome' })).toBeVisible()
    await expect(sections).toHaveText([/^Algoritmos/u, /^Computação/u, /^Sem categoria/u])
    await expect(
      page.getByRole('list', { name: 'Algoritmos' }).locator('.crs-card-link'),
    ).toHaveText(['Grafos', 'Ordenação'])

    // A filter narrows, says so politely, and sections with nothing step aside.
    await tools(page).getByRole('radio', { name: 'Concluídos' }).click()
    await expect(tools(page).getByRole('status')).toHaveText('1 curso')
    await expect(sections).toHaveText([/^Algoritmos.*1 de 2 cursos/u])

    // Kept on the device: both are there after a reload.
    await page.reload()
    await courses(page)
    await expect(tools(page).getByRole('radio', { name: 'Concluídos' })).toBeChecked()
    await expect(tools(page).getByRole('button', { name: 'Ordem: Nome' })).toBeVisible()

    // A search that finds nothing: what was asked, and "Mostrar todos".
    await tools(page).getByRole('searchbox').fill('zzz')
    await expect(page.getByText('Nenhum curso com “zzz” em “Concluídos”.')).toBeVisible()
    await expect(tools(page).getByRole('status')).toHaveText('Nenhum curso encontrado')
    await page.getByRole('button', { name: 'Mostrar todos' }).click()
    await expect(tools(page).getByRole('radio', { name: 'Todos' })).toBeChecked()
    await expect(tools(page).getByRole('searchbox')).toHaveValue('')
    await expect(page.locator('.crs-card')).toHaveCount(5)

    // On a category's page too.
    await tools(page).getByRole('radio', { name: 'Não começados' }).click()
    await go(page, '#/courses/grafos')
    await page.locator('.crs-read-category').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Algoritmos' })).toBeVisible()
    await expect(page.getByText('Nenhum curso em “Não começados”.')).toBeVisible()
    await page.getByRole('button', { name: 'Mostrar todos' }).click()
    await expect(page.locator('.crs-card')).toHaveCount(2)
  })

  test('a section closed stays closed; a course moved from its "⋯" keeps the keyboard on that "⋯"', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    await courses(page)
    const toggle = page.getByRole('button', { name: /^Computação/u })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(card(page, 'Redes')).toBeHidden()
    // The device has it: it is written right after the click, and a reload a few milliseconds
    // later, faster than any hand, would come before it.
    const collapsed = `courses-categories-collapsed:${await vaultId(page)}`
    await expect.poll(() => readDeviceValue(page, collapsed)).toEqual(['computação'])
    await page.reload()
    await courses(page)
    await expect(page.getByRole('button', { name: /^Computação/u })).toHaveAttribute(
      'aria-expanded',
      'false',
    )

    await card(page, 'Ordenação').getByRole('button', { name: 'Mais ações de Ordenação' }).click()
    await page.getByRole('menuitem', { name: 'Mover para categoria…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Categoria do curso' })
    await dialog.getByRole('textbox', { name: 'Categoria' }).fill('Básico')
    await dialog.getByRole('button', { name: 'Salvar categoria' }).click()
    await expect(dialog).toBeHidden()
    const section = page.getByRole('list', { name: 'Básico' })
    await expect(section.locator('.crs-card-link')).toHaveText(['Ordenação'])
    await expect(section.getByRole('button', { name: 'Mais ações de Ordenação' })).toBeFocused()
  })
})
