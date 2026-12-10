import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { axeSource } from './app/axe'
import { expect, test, vaultFiles, writeVaultFile } from './app/fixtures'
import { settled } from './app/settled'

// The notes organized by the person, in the built app on real browser storage: a folder's icon
// and colour, importance markers, named separators in the tree, and the Notas entry.

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

/** Writes files behind the app's back, then reloads so the app reads them. */
async function seed(page: Page, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** Every vault file's text, read straight from the browser's storage. */
async function filesNow(page: Page): Promise<Record<string, string>> {
  for (let attempt = 1; ; attempt++) {
    try {
      const files = await vaultFiles(page)
      return Object.fromEntries(
        Object.entries(files).map(([path, entry]) => [
          path.normalize('NFC'),
          entry.slice(entry.indexOf(' ') + 1),
        ]),
      )
    } catch (error) {
      if (attempt >= 5 || !String(error).includes('NotFoundError')) throw error
      await page.waitForTimeout(100)
    }
  }
}

async function fileText(page: Page, path: string): Promise<string | undefined> {
  return (await filesNow(page))[path]
}

/** A folder's own look file, parsed; empty when there is none. */
async function folderLook(page: Page, folder: string): Promise<unknown> {
  return JSON.parse((await fileText(page, `${folder}/.folder.json`)) ?? '{}') as unknown
}

function tree(page: Page) {
  return page.getByRole('tree', { name: 'Minhas notas' })
}

function row(page: Page, name: string | RegExp) {
  return typeof name === 'string'
    ? tree(page).getByRole('treeitem', { name, exact: true })
    : tree(page).getByRole('treeitem', { name })
}

/**
 * An accessible name made of a shown name and words only assistive technology gets. Browsers differ
 * on the space they put before the hidden comma, so either is accepted.
 */
function labelled(shown: string, hidden: string, whole = true): RegExp {
  return new RegExp(`^${shown} ?, ${hidden}${whole ? '$' : ''}`)
}

/**
 * A drag made of small pointer steps: a single jump from the source to the target does not start
 * a drag in Firefox once the tree has been reordered under the pointer.
 */
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
  const start = await from.boundingBox()
  const end = await to.boundingBox()
  if (start === null || end === null) throw new Error('drag: a row is not on screen')
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 8, { steps: 4 })
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 12 })
  await page.mouse.up()
}

async function treeOptions(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'Opções de Minhas notas' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** The tree's rows in order, by their shown names. */
async function rowNames(page: Page): Promise<string[]> {
  // The hidden kind of a separator is laid out apart, so its text comes on a line of its own.
  const names = await tree(page).locator('[role="treeitem"] .files-name').allInnerTexts()
  return names.map((name) => name.replace(/\s*\n\s*/g, ''))
}

test.describe('a folder’s icon and colour', () => {
  test('are chosen in the picker, written in the folder, and kept through a rename and a move', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    const page = app.page
    await seed(page, {
      'notes/Cálculo/Limites.md': 'Limites.\n',
      'notes/Exatas/Índice.md': 'Índice.\n',
    })

    await row(page, 'Cálculo').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ícone e cor…' }).click()
    const picker = page.getByRole('dialog', { name: 'Ícone e cor de Cálculo' })
    await expect(picker).toBeVisible()
    // The search finds icons by Portuguese words.
    await picker.getByRole('searchbox').fill('somatório')
    await picker.getByRole('option', { name: 'Somatório' }).click()
    await expect(picker.getByRole('option', { name: 'Somatório' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    // The colours are a radio group, moved with the arrows.
    await picker.getByRole('radio', { name: 'Padrão' }).focus()
    for (let step = 0; step < 6; step++) await page.keyboard.press('ArrowRight')
    await expect(picker.getByRole('radio', { name: 'Azul', exact: true })).toBeFocused()
    await expect(picker.getByRole('radio', { name: 'Azul', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await picker.getByRole('button', { name: 'Salvar' }).click()
    await expect(picker).toBeHidden()
    await expect
      .poll(async () => folderLook(page, 'notes/Cálculo'))
      .toEqual({ icon: 'sigma', color: 'blue' })
    // Drawn in its hue, and the folder's own file is never listed.
    await expect(row(page, 'Cálculo').locator('.files-icon')).toHaveCSS(
      'color',
      await page.evaluate(() => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--blue)'
        document.body.append(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        return color
      }),
    )
    await row(page, 'Cálculo').click()
    await expect(row(page, 'Limites')).toBeVisible()
    await expect(tree(page).getByRole('treeitem', { name: /folder/ })).toHaveCount(0)

    // Renamed in place: the look goes with it.
    await row(page, 'Cálculo').focus()
    await page.keyboard.press('F2')
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Cálculo I')
    await page.keyboard.press('Enter')
    await expect(row(page, 'Cálculo I')).toBeFocused()
    await expect
      .poll(async () => folderLook(page, 'notes/Cálculo I'))
      .toEqual({ icon: 'sigma', color: 'blue' })

    // Moved into another folder: still there.
    await page.keyboard.press('Shift+F10')
    await page.getByRole('menuitem', { name: /^Mover para…/ }).click()
    const move = page.getByRole('dialog', { name: 'Mover Cálculo I' })
    // The dialog loads on demand: typed before it opens, the name would go to the tree.
    await expect(move.getByRole('combobox', { name: 'Mover Cálculo I' })).toBeFocused()
    await page.keyboard.type('Exatas')
    await page.keyboard.press('Enter')
    await expect(move).toBeHidden()
    await expect
      .poll(async () => folderLook(page, 'notes/Exatas/Cálculo I'))
      .toEqual({ icon: 'sigma', color: 'blue' })
  })
})

test.describe('importance markers', () => {
  test('are set from the tree and from the note, shown as signs, filtered and pinned on top', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    const page = app.page
    await seed(page, {
      'notes/Grafos.md': '---\ntags: [estruturas]\n---\nVértices.\n',
      'notes/Heaps.md': 'Prioridades.\n',
    })

    await row(page, 'Grafos').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Importância' }).hover()
    await page.getByRole('menuitemradio', { name: 'Alta' }).click()
    // Only its own line is written; the rest of the note stays as it was.
    await expect
      .poll(() => fileText(page, 'notes/Grafos.md'))
      .toBe('---\ntags: [estruturas]\nmarker: alta\n---\nVértices.\n')
    await expect(row(page, labelled('Grafos', 'Importância alta'))).toBeVisible()
    await expect(
      row(page, labelled('Grafos', 'Importância alta')).locator('.marker-shape'),
    ).toHaveAttribute('data-level', 'alta')

    // Só importantes: the tree keeps only the marked notes, and says so.
    await treeOptions(page, 'Só importantes')
    await expect(page.getByText('Mostrando só as notas importantes.')).toBeVisible()
    await expect(row(page, 'Heaps')).toHaveCount(0)
    await page.getByRole('button', { name: 'Mostrar tudo' }).click()
    await expect(row(page, 'Heaps')).toBeVisible()

    // From the note's own menu: pinned, shown by its folder and on top of the tree.
    await row(page, 'Heaps').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Heaps' })).toBeVisible()
    await page.getByRole('button', { name: 'Mais ações: Heaps' }).click()
    await page.getByRole('menuitem', { name: 'Fixar no topo' }).click()
    await expect(page.locator('.note-head .marker-text')).toHaveText('Fixada')
    await expect(row(page, 'Fixadas')).toBeVisible()
    await expect.poll(() => fileText(page, 'notes/Heaps.md')).toContain('marker: fixada\n')
    expect((await rowNames(page))[0]).toBe('Fixadas')
  })
})

test.describe('separators in the tree', () => {
  test('are created, take folders, and keep the order set with the keyboard and by dragging', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    const page = app.page
    await seed(page, {
      'notes/Álgebra/a.md': 'a\n',
      'notes/Biologia/b.md': 'b\n',
      'notes/Cozinha/c.md': 'c\n',
    })

    await treeOptions(page, 'Novo separador')
    await expect(page.getByRole('textbox', { name: 'Nome do novo separador' })).toBeFocused()
    await page.keyboard.type('Faculdade')
    await page.keyboard.press('Enter')
    await expect(row(page, labelled('Faculdade', 'separador', false))).toBeVisible()

    // Into the separator from the folder's menu.
    await row(page, 'Biologia').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Separador' }).hover()
    await page.getByRole('menuitemradio', { name: 'Faculdade' }).click()
    await expect
      .poll(async () => (await rowNames(page)).join(' | '))
      .toBe('Álgebra | Cozinha | Faculdade, separador | Biologia')

    // The moved folder keeps the focus.
    await expect(row(page, 'Biologia')).toBeFocused()

    // Alt+Up moves a loose folder up among the loose ones.
    await row(page, 'Cozinha').focus()
    await expect(row(page, 'Cozinha')).toBeFocused()
    await page.keyboard.press('Alt+ArrowUp')
    await expect
      .poll(async () => (await rowNames(page)).join(' | '))
      .toBe('Cozinha | Álgebra | Faculdade, separador | Biologia')
    await expect(row(page, 'Cozinha')).toBeFocused()

    // Dragged onto the separator: it goes in, at its end.
    await drag(page, row(page, 'Álgebra'), row(page, labelled('Faculdade', 'separador', false)))
    await expect
      .poll(async () => (await rowNames(page)).join(' | '))
      .toBe('Cozinha | Faculdade, separador | Biologia | Álgebra')
    const settings = JSON.parse((await fileText(page, '.studydom/settings.json')) ?? '{}') as {
      notesTree?: { sections: { name: string; folders: string[] }[] }
    }
    expect(settings.notesTree?.sections).toEqual([
      expect.objectContaining({ name: 'Faculdade', folders: ['notes/Biologia', 'notes/Álgebra'] }),
    ])
  })
})

test.describe('the Notas entry', () => {
  test('shows the folders as cards, searches, opens a folder, and takes a dropped note', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    const page = app.page
    await seed(page, {
      'notes/Física/Ondas.md': '---\nmarker: media\n---\nFrequência e comprimento de onda.\n',
      'notes/Química/Ligações.md': 'Iônica e covalente.\n',
      'notes/Ideias.md': 'Uma ideia solta sobre grafos.\n',
      'notes/Física/.folder.json': '{"icon":"atom","color":"purple"}',
    })
    await page.getByRole('link', { name: 'Notas', exact: true }).first().click()
    await expect(page.getByRole('heading', { level: 1, name: 'Notas' })).toBeVisible()

    const fisica = page.getByRole('button', { name: /^Física/ })
    await expect(fisica).toContainText('1 nota')
    await expect(
      page.getByRole('heading', { level: 2, name: 'Fixadas e importantes' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: labelled('Ondas', 'Importância média', false) }).first(),
    ).toBeVisible()
    // Recent notes come with an excerpt of their text.
    await expect(page.getByText('Uma ideia solta sobre grafos.')).toBeVisible()

    // The search lists notes with the words marked.
    await page.getByRole('searchbox', { name: 'Buscar nas notas' }).fill('covalente')
    await expect(
      page.getByRole('heading', { level: 2, name: '1 nota com “covalente”.' }),
    ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(fisica).toBeVisible()

    // A card opens its folder here; the way back returns the focus to the card.
    await fisica.click()
    await expect(page.getByRole('heading', { level: 2, name: 'Física' })).toBeFocused()
    await expect(page.getByRole('link', { name: /^Ondas/ })).toBeVisible()
    await page.getByRole('button', { name: 'Voltar para Notas' }).click()
    await expect(fisica).toBeFocused()

    // A note dragged from the tree onto a card moves into that folder.
    await row(page, 'Ideias').dragTo(page.getByRole('button', { name: /^Química/ }))
    await expect
      .poll(async () => Object.keys(await filesNow(page)))
      .toContain('notes/Química/Ideias.md')
    await expect(page.getByRole('button', { name: /^Química/ })).toContainText('2 notas')
  })
})

/** The axe violations of the page as it is, as short lines. */
async function violations(page: Page): Promise<string[]> {
  await settled(page)
  const results = await new AxeBuilder({ page, axeSource })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  return results.violations.flatMap((violation) =>
    violation.nodes.map((node) =>
      `${violation.id}: ${node.target.join(' ')} ${node.any[0]?.message ?? ''}`.trim(),
    ),
  )
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`accessibility of the organized notes, ${scheme} theme`, () => {
    test('the tree, the icon picker, the entry and a marked note have no violations a tool can find', async ({
      app,
    }) => {
      test.setTimeout(120_000)
      await app.page.emulateMedia({ colorScheme: scheme })
      await app.open()
      await createVault(app.page)
      const page = app.page
      await seed(page, {
        'notes/Cálculo/Limites.md': '---\nmarker: ["fixada","alta"]\n---\nLimites.\n',
        'notes/Cálculo/.folder.json': '{"icon":"sigma","color":"blue"}',
        'notes/Física/Ondas.md': '---\nmarker: media\n---\nOndas.\n',
        'notes/Física/.folder.json': '{"icon":"atom","color":"purple"}',
        'notes/Química/Ligações.md': '---\nmarker: baixa\n---\nLigações.\n',
        'notes/Receitas/Pão.md': 'Pão.\n',
        'notes/Receitas/.folder.json': '{"icon":"chef-hat","color":"red"}',
        '.studydom/settings.json': JSON.stringify({
          notesTree: {
            sections: [
              { id: 'fac', name: 'Faculdade', folders: ['notes/Cálculo', 'notes/Física'] },
            ],
            loose: [],
          },
        }),
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
      await page.getByRole('link', { name: 'Notas', exact: true }).first().click()
      await expect(page.getByRole('button', { name: /^Cálculo/ })).toBeVisible()
      await row(page, 'Cálculo').click()
      await row(page, 'Física').click()
      await expect(row(page, labelled('Ondas', 'Importância média', false))).toBeVisible()
      const found = (await violations(page)).map((line) => `árvore e entrada — ${line}`)

      await page.getByRole('button', { name: /^Cálculo/ }).click()
      await expect(page.getByRole('heading', { level: 2, name: 'Cálculo' })).toBeVisible()
      found.push(...(await violations(page)).map((line) => `pasta aberta — ${line}`))

      await row(page, 'Física').click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Ícone e cor…' }).click()
      const picker = page.getByRole('dialog', { name: 'Ícone e cor de Física' })
      await expect(picker.getByRole('option', { name: 'Pasta', exact: true })).toBeVisible()
      found.push(...(await violations(page)).map((line) => `seletor de ícone — ${line}`))
      await page.keyboard.press('Escape')
      await expect(picker).toBeHidden()

      await row(page, labelled('Limites', 'Importância alta', false))
        .first()
        .click()
      await expect(page.getByRole('heading', { level: 1, name: 'Limites' })).toBeVisible()
      await expect(page.locator('.note-head .marker-text')).toHaveText('Importância alta, fixada')
      found.push(...(await violations(page)).map((line) => `nota marcada — ${line}`))
      expect(found).toEqual([])
    })
  })
}
