import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// The menu bar, a choice in Aparência: the areas across the top, each a place and a menu of what
// it holds (Cursos → Backend → Python → a course → a lesson, every level a page), reached by mouse
// and by keyboard alone; the sidebar shown only in Notas; switching keeps panes and tabs.

const greeting = /^Bo(m dia|a tarde|a noite)\./

function course(folder: string, title: string, category: string | null, lessons: string[]) {
  const id = `c-${folder}`
  const files: Record<string, string> = {
    [`courses/${folder}/course.md`]: `---\ntype: course\nid: ${id}\ntitle: "${title}"\n${
      category === null ? '' : `category: ${category}\n`
    }---\nUm curso.\n\n## Aulas\n\n${lessons
      .map((lesson, index) => `- [[0${String(index + 1)}-aula|${lesson}]]`)
      .join('\n')}\n`,
  }
  lessons.forEach((lesson, index) => {
    files[`courses/${folder}/0${String(index + 1)}-aula.md`] =
      `---\ntype: lesson\nid: ${id}-${String(index)}\ncourse: ${id}\ntitle: "${lesson}"\n---\nTexto de ${lesson}.\n`
  })
  return files
}

const files: Record<string, string> = {
  'notes/Grafos.md': 'Vértices e arestas.\n',
  'notes/Heaps.md': 'Um heap binário.\n',
  'notes/estruturas/Pilhas.md': 'Último a entrar.\n',
  'notes/estruturas/arvores/AVL.md': 'Balanceada.\n',
  ...course('python-web', 'Python para web', 'Backend/Python', ['Rotas', 'Modelos']),
  ...course('fastapi', 'APIs com FastAPI', 'Backend/Python', ['Primeira rota']),
  ...course('go', 'Concorrência em Go', 'Backend/Go', ['Goroutines']),
  ...course('sql', 'SQL do zero', 'Backend', ['SELECT']),
  ...course('react', 'React na prática', 'Frontend', ['Componentes']),
  ...course('css', 'Layout com CSS', 'Frontend', ['Grid']),
  ...course('algebra', 'Álgebra linear', null, ['Vetores']),
}

async function vaultWithCourses(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return page
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

/** Runs a palette command by its title, with the modifier the app announces. */
async function command(page: Page, title: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  await page.keyboard.press(`${announced?.startsWith('Meta') === true ? 'Meta' : 'Control'}+k`)
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await expect(palette).toBeVisible()
  await page.keyboard.type(`>${title}`)
  await expect(palette.getByRole('option', { name: title, exact: true })).toBeVisible()
  await palette.getByRole('option', { name: title, exact: true }).click()
  await expect(palette).toBeHidden()
}

async function chooseMenuBar(page: Page): Promise<Locator> {
  await go(page, '#/configuracoes/aparencia')
  await page
    .getByRole('radiogroup', { name: 'Navegação' })
    .getByRole('radio', { name: /^Barra de menus/ })
    .click()
  const bar = page.getByRole('menubar', { name: 'Áreas' })
  await expect(bar).toBeVisible()
  return bar
}

function top(page: Page, name: string | RegExp): Locator {
  return page.getByRole('menubar', { name: 'Áreas' }).getByRole('menuitem', { name })
}

/** A menu item by the start of its name ("Backend, 4" is "Backend"). */
function entry(page: Page, start: string): Locator {
  return page
    .getByRole('menu')
    .getByRole('menuitem', { name: new RegExp(`^${start}(,|$)`) })
    .first()
}

/** Opens Cursos → Backend → Python by hovering, as a person with a mouse would. */
async function hoverToPython(page: Page): Promise<void> {
  await top(page, 'Cursos').hover()
  await expect(entry(page, 'Backend')).toBeVisible()
  await entry(page, 'Backend').hover()
  await expect(entry(page, 'Python')).toBeVisible()
  await entry(page, 'Python').hover()
  await expect(entry(page, 'Python para web')).toBeVisible()
}

test.describe('the menu bar', () => {
  test('is chosen in Aparência, kept on reload, and the sidebar is only in Notas', async ({
    app,
  }) => {
    const page = await vaultWithCourses(app)
    await expect(page.getByRole('menubar')).toHaveCount(0)
    await chooseMenuBar(page)
    await expect(
      page
        .getByRole('radiogroup', { name: 'Navegação' })
        .getByRole('radio', { name: /^Barra de menus/ }),
    ).toBeChecked()

    await page.reload()
    await expect(page.getByRole('menubar', { name: 'Áreas' })).toBeVisible()
    // Elsewhere the sheet has the whole width: no destinations at the side, no tree.
    await go(page, '#/')
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeHidden()
    await expect(page.getByRole('tree', { name: 'Minhas notas' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Recolher barra lateral' })).toBeHidden()

    // In Notas the sidebar is back, holding only "Minhas notas"; its toggle works there.
    await top(page, 'Notas').click()
    const tree = page.getByRole('tree', { name: 'Minhas notas' })
    await expect(tree).toBeVisible()
    await expect(page.getByRole('link', { name: 'Início' })).toBeHidden()
    await page.getByRole('button', { name: 'Recolher barra lateral' }).click()
    await expect(tree).toBeHidden()
    await page.getByRole('button', { name: 'Mostrar barra lateral' }).click()
    await expect(tree).toBeVisible()
  })

  test('every level of Cursos → Backend → Python → course → lesson is a page', async ({ app }) => {
    const page = await vaultWithCourses(app)
    await chooseMenuBar(page)

    await hoverToPython(page)
    await entry(page, 'Python para web').hover()
    await expect(entry(page, 'Rotas')).toBeVisible()
    await entry(page, 'Rotas').click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: 'Rotas' })).toBeVisible()

    await hoverToPython(page)
    await entry(page, 'Python para web').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Python para web' })).toBeVisible()

    await hoverToPython(page)
    await entry(page, 'Python').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Python' })).toBeVisible()
    // The category's page is the Cursos list: its order is the list's ("Mexidos por último" unless
    // chosen otherwise), so the course just opened comes first. The menus keep their own order.
    await expect(page.getByRole('list', { name: 'Python' }).getByRole('link')).toHaveText([
      'Python para web',
      'APIs com FastAPI',
    ])
    await expect(page.getByRole('navigation', { name: 'Caminho da categoria' })).toContainText(
      'Backend',
    )

    await top(page, 'Cursos').hover()
    await entry(page, 'Backend').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Backend' })).toBeVisible()
    await expect(page).toHaveURL(/#\/courses\?categoria=Backend$/)

    await top(page, 'Cursos').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      /^Backend/,
      /^Frontend/,
      /^Sem categoria/,
    ])
  })

  test('a diagonal move toward a submenu keeps it open', async ({ app }) => {
    const page = await vaultWithCourses(app)
    await chooseMenuBar(page)
    await top(page, 'Cursos').hover()
    const backend = entry(page, 'Backend')
    await backend.hover()
    const sql = entry(page, 'SQL do zero')
    await expect(sql).toBeVisible()

    // From Backend down-right to the submenu's last item, across Frontend and Sem categoria.
    const from = await backend.boundingBox()
    const to = await sql.boundingBox()
    if (from === null || to === null) throw new Error('no boxes')
    await page.mouse.move(from.x + from.width - 12, from.y + from.height / 2)
    await page.mouse.move(to.x + 16, to.y + to.height / 2, { steps: 8 })
    await expect(sql).toBeVisible()
    await expect(sql).toBeFocused()
    await sql.click()
    await expect(page.getByRole('heading', { level: 1, name: 'SQL do zero' })).toBeVisible()
  })

  test('works from the keyboard alone', async ({ app }) => {
    const page = await vaultWithCourses(app)
    await chooseMenuBar(page)
    await go(page, '#/')
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeFocused()

    // Tab reaches the bar; arrows move between the areas, Home and End go to the ends.
    await top(page, 'Início').focus()
    await page.keyboard.press('End')
    await expect(top(page, 'Configurações')).toBeFocused()
    await page.keyboard.press('Home')
    await expect(top(page, 'Início')).toBeFocused()
    for (const name of ['Tarefas', 'Revisão', 'Notas', 'Cursos']) {
      await page.keyboard.press('ArrowRight')
      await expect(top(page, new RegExp(`^${name}`))).toBeFocused()
    }

    // Down opens the menu on its first item; Right opens a submenu; Esc closes one level.
    await page.keyboard.press('ArrowDown')
    await expect(entry(page, 'Backend')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(entry(page, 'Go')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(entry(page, 'Backend')).toBeFocused()
    await expect(entry(page, 'Go')).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(top(page, 'Cursos')).toBeFocused()

    // Enter on an item with a submenu goes to its page; on a top item, to its area.
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowDown')
    await expect(entry(page, 'Python')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(entry(page, 'APIs com FastAPI')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(entry(page, 'Python para web')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Python para web' })).toBeVisible()
    await expect(page.getByRole('menu')).toHaveCount(0)

    await top(page, 'Revisão').focus()
    await page.keyboard.press('ArrowRight')
    await expect(top(page, 'Notas')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('tree', { name: 'Minhas notas' })).toBeVisible()
    await expect(top(page, 'Notas')).toHaveAttribute('aria-current', 'page')
  })

  test('a folder of Notas opens in the tree, and switching back keeps panes and tabs', async ({
    app,
  }) => {
    const page = await vaultWithCourses(app)
    await go(page, '#/notes/notes/Grafos.md')
    await expect(page.getByRole('tab', { name: /^Grafos/ })).toBeVisible()
    await go(page, '#/notes/notes/Heaps.md')
    await expect(page.getByRole('tab', { name: /^Heaps/ })).toBeVisible()
    await command(page, 'Novo painel')
    await expect(page.getByRole('region', { name: /^Painel \d de 2:/ })).toHaveCount(2)

    await command(page, 'Usar barra de menus')
    await expect(page.getByRole('menubar', { name: 'Áreas' })).toBeVisible()
    await expect(page.getByRole('region', { name: /^Painel \d de 2:/ })).toHaveCount(2)
    await expect(page.getByRole('tab', { name: /^Grafos/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /^Heaps/ })).toBeVisible()

    // Notas → estruturas → arvores: the notes area, the folder open in the tree.
    await top(page, 'Notas').hover()
    await entry(page, 'estruturas').hover()
    await entry(page, 'arvores').click()
    const tree = page.getByRole('tree', { name: 'Minhas notas' })
    await expect(tree.getByRole('treeitem', { name: /^AVL/ })).toBeVisible()

    await command(page, 'Usar barra lateral')
    await expect(page.getByRole('menubar')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
    await expect(page.getByRole('region', { name: /^Painel \d de 2:/ })).toHaveCount(2)
    await expect(page.getByRole('tab', { name: /^Grafos/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /^Heaps/ })).toBeVisible()
    await expect(tree.getByRole('treeitem', { name: /^AVL/ })).toBeVisible()
  })

  test('a course gets a category from its menu, writing only that line', async ({ app }) => {
    const page = await vaultWithCourses(app)
    await go(page, '#/courses/algebra')
    await expect(page.getByRole('heading', { level: 1, name: 'Álgebra linear' })).toBeVisible()
    const before = (await vaultFiles(page))['courses/algebra/course.md'] ?? ''
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await page.getByRole('menuitem', { name: 'Definir categoria…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Categoria do curso' })
    await dialog.getByRole('textbox', { name: 'Categoria' }).fill('Matemática//Álgebra')
    await dialog.getByRole('button', { name: 'Salvar categoria' }).click()
    await expect(dialog.getByText(/de 1 a 4 nomes/).first()).toBeVisible()
    await dialog.getByRole('textbox', { name: 'Categoria' }).fill('Matemática/Álgebra')
    await dialog.getByRole('button', { name: 'Salvar categoria' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('link', { name: 'Matemática › Álgebra' })).toBeVisible()
    const after = (await vaultFiles(page))['courses/algebra/course.md'] ?? ''
    const body = (text: string) => text.slice(text.indexOf(' ') + 1)
    expect(body(after)).toBe(
      body(before).replace('---\nUm curso.', 'category: "Matemática/Álgebra"\n---\nUm curso.'),
    )
  })
})

test.describe('a device that never chose', () => {
  test.use({ device: { guides: 'off' } })

  test('opens with the menu bar and the light theme, each still a choice away', async ({ app }) => {
    const { page } = app
    await page.emulateMedia({ colorScheme: 'dark' })
    await app.open()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect(page.getByRole('menubar', { name: 'Áreas' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeHidden()

    await go(page, '#/configuracoes/aparencia')
    const sidebar = page
      .getByRole('radiogroup', { name: 'Navegação' })
      .getByRole('radio', { name: /^Barra lateral/ })
    await sidebar.click()
    await expect(page.getByRole('menubar')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  })
})
