import type { Page } from '@playwright/test'
import { DEVICE_DEFAULTS, expect, test, vaultFiles } from './app/fixtures'

// The areas' layout in the built app: in Configurações › Aparência › "Áreas do app", an area moved
// into another group by the keyboard and another hidden by its switch; the bar follows at once and
// again after a reload (the layout is kept in the vault's settings, `navigation.items`); an area
// hidden by a right click on the bar; a hidden area opened by its address shows its screen with a
// line that offers to show it again; "Restaurar a ordem padrão" brings everything back.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const DEFAULT_BAR = [
  'Início',
  'Tarefas',
  'Revisão',
  'Notas',
  'Cursos',
  'Roadmaps',
  'Flashcards',
  'Leituras',
  'Problemas',
  'Questões',
  'Blog',
  'Configurações',
]

/** The menu bar's top items shown, left to right ("Mais" is shown only when some do not fit). */
async function barItems(page: Page): Promise<string[]> {
  return page
    .locator('.app-menubar-row .ui-menubar-trigger:not([data-overflow]) .ui-menu-label')
    .evaluateAll((labels) => labels.map((label) => label.textContent))
}

/** The sidebar's groups, each with its areas, top to bottom. */
async function sidebarGroups(page: Page): Promise<[string, string[]][]> {
  return page
    .locator('.app-sidebar .app-nav-group')
    .evaluateAll((groups) =>
      groups.map((group): [string, string[]] => [
        group.querySelector('.app-nav-group-label')?.textContent ?? '',
        [...group.querySelectorAll('.app-nav-label')].map((label) => label.textContent),
      ]),
    )
}

async function storedItems(page: Page): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    try {
      const entry = (await vaultFiles(page))['.studydom/settings.json']
      if (entry === undefined) return undefined
      const settings = JSON.parse(entry.slice(entry.indexOf(' ') + 1)) as {
        navigation?: { items?: unknown }
      }
      return settings.navigation?.items
    } catch (error) {
      if (attempt >= 5) throw error
    }
  }
}

test.describe('the areas of the app, with the menu bar', () => {
  test.use({ device: { ...DEVICE_DEFAULTS, 'nav-mode': 'menubar' } })

  test('moves one area, hides another, keeps both after a reload, and restores', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect.poll(() => barItems(page)).toEqual(DEFAULT_BAR)

    await page.getByRole('menubar').getByRole('menuitem', { name: 'Configurações' }).click()
    const section = page.getByRole('group', { name: 'Áreas do app' })

    // Cursos goes down past Roadmaps, Flashcards, Leituras and the divider of Prática.
    await section.getByRole('button', { name: /^Cursos, 5 de 13: mover/u }).focus()
    for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowDown')
    await expect(section.getByText('Cursos agora está em Prática, 1 de 3.')).toBeAttached()

    // Flashcards leaves the bar by its switch.
    const decks = section.getByRole('switch', { name: 'Mostrar Flashcards' })
    await decks.focus()
    await page.keyboard.press('Space')
    await expect(decks).not.toBeChecked()

    const changed = [
      'Início',
      'Tarefas',
      'Revisão',
      'Notas',
      'Roadmaps',
      'Leituras',
      'Cursos',
      'Problemas',
      'Questões',
      'Blog',
      'Configurações',
    ]
    await expect.poll(() => barItems(page)).toEqual(changed)
    await expect
      .poll(() => storedItems(page))
      .toEqual([
        { group: 'today' },
        { area: 'home' },
        { area: 'tasks' },
        { area: 'review' },
        { group: 'library' },
        { area: 'notes' },
        { area: 'tracks' },
        { area: 'decks', hidden: true },
        { area: 'readings' },
        { group: 'practice' },
        { area: 'courses' },
        { area: 'problems' },
        { area: 'questions' },
        { group: 'writing' },
        { area: 'blog' },
      ])

    // ---- kept: the same bar after a reload ---------------------------------------------------
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect.poll(() => barItems(page)).toEqual(changed)

    // ---- a right click on the bar hides Blog -------------------------------------------------
    await page
      .getByRole('menubar')
      .getByRole('menuitem', { name: 'Blog' })
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ocultar Blog' }).click()
    await expect.poll(() => barItems(page)).toEqual(changed.filter((name) => name !== 'Blog'))

    // ---- Blog opened by its address: its screen, with the line that shows it again -----------
    await page.evaluate(() => {
      location.hash = '#/blog'
    })
    const line = page.getByText('A área Blog está oculta na navegação.')
    await expect(line).toBeVisible()
    await page.getByRole('button', { name: 'Mostrar Blog' }).click()
    await expect(line).toBeHidden()
    await expect.poll(() => barItems(page)).toEqual(changed)

    // ---- "Restaurar a ordem padrão" ------------------------------------------------------------
    await page.getByRole('menubar').getByRole('menuitem', { name: 'Configurações' }).click()
    await section.getByRole('button', { name: 'Restaurar a ordem padrão' }).click()
    await expect.poll(() => barItems(page)).toEqual(DEFAULT_BAR)
    await expect(section.getByRole('switch', { name: 'Mostrar Flashcards' })).toBeChecked()
  })
})

test.describe('the areas of the app, with the sidebar', () => {
  test('hides an area by a right click and organizes them from the same menu', async ({ app }) => {
    test.setTimeout(90_000)
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    const nav = page.locator('.app-sidebar').getByRole('navigation')
    await nav.getByRole('link', { name: 'Blog' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ocultar Blog' }).click()
    // Escrita had only Blog: the group goes with it.
    await expect
      .poll(() => sidebarGroups(page))
      .toEqual([
        ['Hoje', ['Início', 'Tarefas', 'Revisão']],
        ['Biblioteca', ['Notas', 'Cursos', 'Roadmaps', 'Flashcards', 'Leituras']],
        ['Prática', ['Problemas', 'Questões']],
      ])
    await expect.poll(() => storedItems(page)).toContainEqual({ area: 'blog', hidden: true })
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect.poll(() => sidebarGroups(page)).toHaveLength(3)

    await nav.getByRole('link', { name: 'Notas' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Organizar áreas…' }).click()
    const section = page.getByRole('group', { name: 'Áreas do app' })
    await expect(section).toBeFocused()
    await expect(section.getByRole('switch', { name: 'Mostrar Blog' })).not.toBeChecked()
  })
})

/**
 * What is wrong with the menu bar's row as drawn: a top item (or the profile chip) over another,
 * past the row's edge, or not the element found at its own centre.
 */
async function barClashes(page: Page): Promise<string[]> {
  return page.locator('.app-menubar-row').evaluate((row) => {
    const edge = row.getBoundingClientRect()
    const items = [
      ...row.querySelectorAll<HTMLElement>(
        '.ui-menubar-trigger:not([data-overflow]), .app-menubar-profile .app-nav-item',
      ),
    ].map((element) => ({
      name: element.getAttribute('aria-label') ?? element.innerText.replace(/\s+/gu, ' ').trim(),
      element,
      box: element.getBoundingClientRect(),
    }))
    const found: string[] = []
    items.forEach(({ name, element, box }, index) => {
      if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5)
        found.push(`${name}: past the edge`)
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      if (hit === null || !element.contains(hit)) found.push(`${name}: covered`)
      for (const other of items.slice(index + 1)) {
        const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left)
        if (across > 0.5) found.push(`${name} over ${other.name}`)
      }
    })
    return found
  })
}

for (const textScale of [100, 150]) {
  test.describe(`the menu bar with every area, text at ${String(textScale)}%`, () => {
    test.use({
      device: {
        ...DEVICE_DEFAULTS,
        'nav-mode': 'menubar',
        ...(textScale === 100 ? {} : { reading: { textScale } }),
      },
    })

    test('never draws one item over another, from 1024 to 1920 wide', async ({ app }) => {
      test.setTimeout(90_000)
      const { page } = app
      await app.open()
      await page.getByRole('button', { name: 'Começar' }).click()
      await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
      await page.evaluate(() => document.fonts.ready)

      const found: string[] = []
      for (let width = 1024; width <= 1920; width += 64) {
        await page.setViewportSize({ width, height: 720 })
        await page.mouse.move(width / 2, 600)
        await page.waitForTimeout(100)
        found.push(...(await barClashes(page)).map((line) => `${String(width)}: ${line}`))
      }
      expect(found).toEqual([])

      // At the narrowest, what does not fit is in "Mais", each area still a place.
      await page.setViewportSize({ width: 1024, height: 720 })
      const bar = page.getByRole('menubar')
      await bar.getByRole('menuitem', { name: 'Mais áreas' }).click()
      await page.getByRole('menu').getByRole('menuitem', { name: 'Blog' }).click()
      await expect(page).toHaveURL(/#\/blog$/u)
      await bar.getByRole('menuitem', { name: 'Configurações' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible()
    })
  })
}
