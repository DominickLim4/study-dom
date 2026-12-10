import type { Locator, Page } from '@playwright/test'
import {
  expect,
  readDeviceValue,
  test,
  vaultFiles,
  writeVaultFile,
  type AppFixture,
} from './app/fixtures'

// Roadmaps and code blocks in the built app: a roadmap opened, a block marked and the progress
// counted, the keyboard walking the map; a block's references (where to study it) linked by typing
// without the editor, and opened; the editor adding, moving, linking, renaming and saving blocks;
// the mouse wheel zooming the map and a right click making a block where it was; a
// save that meets a file changed elsewhere never overwrites it; an old track turns into a roadmap
// on its first save. JavaScript and Python blocks of a note run with their output under
// them, and the file's bytes do not change. No request leaves the app's address.

const greeting = /^Bo(m dia|a tarde|a noite)\./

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

const ROADMAP = [
  '---',
  'type: track',
  'id: t-caminhos',
  'title: Caminhos',
  '---',
  'Do BFS ao Dijkstra.',
  '',
  '## Fundamentos',
  '',
  '- [[Grafos]]',
  '- BFS',
  '- DFS ^dfs',
  '',
  '## Pesos',
  '',
  '- Relaxamento',
  '',
  '```roadmap',
  'version 1',
  '```',
  '',
].join('\n')

const OLD_TRACK =
  '---\ntype: track\nid: t-antiga\ntitle: Antiga\n---\nUma trilha.\n\n- [[Grafos]]\n- [[BFS]]\n'

/** A vault with a note, a roadmap and an old track; the roadmap opened from the list. */
async function openRoadmapScreen(app: AppFixture, title = 'Caminhos'): Promise<void> {
  const { page } = app
  await createVault(app)
  await writeVaultFile(page, 'notes/Grafos.md', '---\nid: n-grafos\n---\nVértices e arestas.\n')
  await writeVaultFile(page, 'tracks/Caminhos.md', ROADMAP)
  await writeVaultFile(page, 'tracks/Antiga.md', OLD_TRACK)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Roadmaps' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
  await page.locator('.rml-card').filter({ hasText: title }).getByRole('link').first().click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

/** The text of a vault file, without the modification time `vaultFiles` puts before it. */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  return (await vaultFiles(page))[path]?.replace(/^\d+ /u, '')
}

function map(page: Page, title = 'Caminhos') {
  return page.getByRole('tree', { name: `Mapa do roadmap ${title}` })
}

function block(page: Page, name: string, title = 'Caminhos') {
  return map(page, title).getByRole('treeitem', { name: new RegExp(`^Bloco: ${name}(,|$)`) })
}

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('not on screen')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Drags with the mouse from one point to another in small steps. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + (to.x - from.x) / 4, from.y + (to.y - from.y) / 4, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}

/** Adds a topic to the right of `parent` and names it. */
async function addTopic(page: Page, parent: string, name: string): Promise<void> {
  await block(page, parent).click()
  await page.getByRole('button', { name: 'Tópico à direita' }).first().click()
  const field = page.getByRole('textbox', { name: 'Nome do bloco' })
  await expect(field).toBeFocused()
  await field.fill(name)
  await field.press('Enter')
  await expect(block(page, name)).toBeVisible()
}

test.describe('roadmaps', () => {
  test('a roadmap opens, a block is marked and counted, and the keyboard walks the map', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await openRoadmapScreen(app)
    await expect(map(page).getByRole('treeitem')).toHaveCount(5)
    await expect(page.getByText('0 de 5 blocos')).toBeVisible()

    // A linked note is a reference, with its own situation; the block is marked by hand.
    await block(page, 'Fundamentos').click()
    let panel = page.getByRole('complementary', { name: 'Fundamentos' })
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Feito' })).toBeEnabled()
    await expect(panel.getByRole('heading', { name: 'Onde estudar' })).toBeVisible()
    await expect(panel.getByRole('link', { name: 'Grafos' })).toBeVisible()
    await expect(panel.getByText('Nota · não começada')).toBeVisible()

    await block(page, 'BFS').click()
    panel = page.getByRole('complementary', { name: 'BFS' })
    await panel.getByRole('button', { name: 'Feito' }).click()
    await expect(panel.getByRole('button', { name: 'Feito' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(block(page, 'BFS')).toHaveAccessibleName(/^Bloco: BFS, feito/u)
    await expect(page.getByText('1 de 5 blocos')).toBeVisible()
    await panel.getByRole('button', { name: 'Fechar' }).click()
    await expect(panel).toBeHidden()

    // Up and down in reading order; Enter opens the block, Esc closes it.
    await block(page, 'BFS').focus()
    await page.keyboard.press('ArrowDown')
    await expect(block(page, 'DFS')).toBeFocused()
    await page.keyboard.press('Home')
    await expect(block(page, 'Fundamentos')).toBeFocused()
    await page.keyboard.press('End')
    await expect(block(page, 'Relaxamento')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('complementary', { name: 'Relaxamento' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('complementary', { name: 'Relaxamento' })).toBeHidden()

    // The mark stays after a reload.
    await page.reload()
    await expect(block(page, 'BFS')).toHaveAccessibleName(/^Bloco: BFS, feito/u)
    await expect(page.getByText('1 de 5 blocos')).toBeVisible()
    expect(outside).toEqual([])
  })

  test('a neighboring block stays clickable when the panel narrows the canvas before resize is reported', async ({
    app,
  }) => {
    const { page } = app
    await page.addInitScript(() => {
      // Keep the canvas's last reported width while the panel shrinks it. Its actual width
      // still changes immediately, so focusing a block can read it straight from the DOM.
      const NativeResizeObserver = window.ResizeObserver
      window.ResizeObserver = class extends NativeResizeObserver {
        constructor(callback: ResizeObserverCallback) {
          let canvasWidth = 0
          super((entries, observer) => {
            const canvas = entries.find(({ target }) => target.classList.contains('rm-canvas'))
            const width = canvas?.target.clientWidth
            if (width !== undefined) {
              if (width < canvasWidth) return
              canvasWidth = width
            }
            callback(entries, observer)
          })
        }
      }
    })
    await openRoadmapScreen(app)

    await block(page, 'Fundamentos').click()
    await expect(page.getByRole('complementary', { name: 'Fundamentos' })).toBeVisible()
    await expect(block(page, 'Fundamentos')).toBeFocused()

    const neighbor = block(page, 'BFS')
    await expect(neighbor).toBeInViewport({ ratio: 0.9 })
    await neighbor.click()
    await expect(page.getByRole('complementary', { name: 'BFS' })).toBeVisible()
  })

  test('a block links where to study it by typing, without the editor, and opens it', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await writeVaultFile(
      page,
      'courses/Python/course.md',
      '---\ntype: course\nid: c-py\ntitle: Python\n---\n## Básico\n- [[01-a]]\n## Funções\n- [[02-b]]\n',
    )
    for (const [file, id, title] of [
      ['01-a', 'l-a', 'Variáveis'],
      ['02-b', 'l-b', 'Definir funções'],
    ] as const) {
      await writeVaultFile(
        page,
        `courses/Python/${file}.md`,
        `---\ntype: lesson\nid: ${id}\ncourse: c-py\ntitle: ${title}\n---\nTexto.\n`,
      )
    }
    await writeVaultFile(page, 'notes/Grafos.md', '---\nid: n-grafos\n---\nVértices e arestas.\n')
    await writeVaultFile(page, 'tracks/Caminhos.md', ROADMAP)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.getByRole('navigation').getByRole('link', { name: 'Roadmaps' }).click()
    await page
      .locator('.rml-card')
      .filter({ hasText: 'Caminhos' })
      .getByRole('link')
      .first()
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Caminhos' })).toBeVisible()

    // "/" goes to the search; typing finds the course's module, linked at once.
    await block(page, 'Relaxamento').click()
    const panel = page.getByRole('complementary', { name: 'Relaxamento' })
    await expect(panel.getByText(/Nada ligado ainda/u)).toBeVisible()
    await page.keyboard.press('/')
    const search = panel.getByRole('searchbox', { name: 'Ligar uma nota, aula, curso ou problema' })
    await expect(search).toBeFocused()
    await search.fill('funções')
    await panel.getByRole('button', { name: 'Ligar Python › Funções' }).click()
    const reference = panel.getByRole('link', { name: 'Python › Funções' })
    await expect(reference).toBeVisible()
    await expect(panel.getByText('Módulo do curso · não começado · 0 de 1 aula')).toBeVisible()
    await expect(search).toHaveValue('')
    await expect(page.getByRole('button', { name: 'Salvar' })).toHaveCount(0)
    expect(await fileText(page, 'tracks/Caminhos.md')).toContain('[[Python#Funções]]')

    // A note too, with Enter on the first result; then taken away with the small button.
    await search.fill('grafos')
    await expect(panel.getByRole('button', { name: 'Ligar Grafos' })).toBeVisible()
    await search.press('Enter')
    await expect(panel.getByRole('link', { name: 'Grafos' })).toBeVisible()
    await panel.getByRole('button', { name: 'Tirar “Grafos” deste bloco' }).click()
    await expect(panel.getByRole('link', { name: 'Grafos' })).toHaveCount(0)
    // Only the block "Fundamentos" still names the note.
    await expect
      .poll(async () => (await fileText(page, 'tracks/Caminhos.md'))?.split('[[Grafos]]').length)
      .toBe(2)
    // The block is still marked by hand only.
    await expect(panel.getByRole('button', { name: 'Feito' })).toBeEnabled()

    // The reference opens the course at its module.
    await reference.click()
    await expect(page.getByRole('heading', { level: 1, name: 'Python' })).toBeVisible()
    await expect(page).toHaveURL(/#\/courses\/Python\?modulo=Fun%C3%A7%C3%B5es$/u)
    await expect(page.locator('.crs-module[data-target]')).toContainText('Definir funções')
    expect(outside).toEqual([])
  })

  test('the editor adds, moves, links, renames and saves blocks', async ({ app }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await openRoadmapScreen(app)
    await page.getByRole('button', { name: 'Editar', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Salvar' })).toBeVisible()

    await addTopic(page, 'Pesos', 'Dijkstra')

    // Moved by dragging.
    const before = await center(block(page, 'Relaxamento'))
    await drag(page, before, { x: before.x - 40, y: before.y + 120 })
    await expect
      .poll(async () => (await center(block(page, 'Relaxamento'))).y)
      .toBeGreaterThan(before.y + 60)

    // Linked by pulling a handle onto another block; the line is then restyled.
    await page
      .getByRole('complementary', { name: 'Dijkstra' })
      .getByRole('button', { name: 'Fechar' })
      .click()
    await page.getByRole('button', { name: 'Ajustar à tela' }).click()
    await block(page, 'Dijkstra').hover()
    const handle = page.locator('[data-handle="dijkstra"][data-at="right"]')
    await drag(page, await center(handle), await center(block(page, 'Fundamentos')))
    const lineBar = page.getByRole('toolbar', { name: 'Tipo de linha' })
    await expect(lineBar).toBeVisible()
    await lineBar.getByRole('button', { name: 'Linha cheia' }).click()
    await expect(lineBar.getByRole('button', { name: 'Linha cheia' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    // Renamed in place: the key stays.
    await block(page, 'DFS').dblclick()
    const field = page.getByRole('textbox', { name: 'Nome do bloco' })
    await field.fill('Busca em profundidade')
    await field.press('Enter')
    await expect(block(page, 'Busca em profundidade')).toBeVisible()

    // Deleted, then brought back.
    await block(page, 'Busca em profundidade').click()
    await page.keyboard.press('Delete')
    await expect(block(page, 'Busca em profundidade')).toHaveCount(0)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(block(page, 'Busca em profundidade')).toBeVisible()

    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.getByRole('status').filter({ hasText: 'Salvo' })).toBeVisible()
    const text = (await fileText(page, 'tracks/Caminhos.md')) ?? ''
    expect(text).toContain('- Dijkstra')
    expect(text).toContain('- Busca em profundidade ^dfs')
    expect(text).toContain('edge dijkstra -> fundamentos solid')
    expect(text).toMatch(/node relaxamento .*x=-?\d+ y=-?\d+/u)
    expect(text).toContain('- [[Grafos]]')

    // Leaving the editor shows the saved map.
    await page.getByRole('button', { name: 'Concluir' }).click()
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toBeVisible()
    await expect(map(page).getByRole('treeitem')).toHaveCount(6)
    expect(outside).toEqual([])
  })

  test('the mouse wheel zooms the map; a right click on the empty map makes a block there', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await openRoadmapScreen(app)
    const canvas = page.locator('.rm-canvas')
    const area = await canvas.boundingBox()
    if (area === null) throw new Error('no canvas')
    const level = page.locator('.rm-zoom-level [aria-hidden="true"]')
    const percent = async () => Number.parseInt((await level.textContent()) ?? '', 10)

    // A notch of the wheel zooms one step of the buttons, at the pointer; the page stays put.
    const start = await percent()
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
    await page.mouse.wheel(0, -100)
    await expect.poll(percent).toBe(Math.round(start * 1.2))
    // A pause ends the burst; the other way zooms back out.
    await page.waitForTimeout(300)
    await page.mouse.wheel(0, 100)
    await expect.poll(percent).toBe(start)
    expect(
      await page.evaluate(() => [window.scrollY, document.scrollingElement?.scrollTop]),
    ).toEqual([0, 0])
    expect((await canvas.boundingBox())?.y).toBe(area.y)

    // Shift+F10 on a block shows its actions; Esc closes the menu and gives the focus back.
    await block(page, 'BFS').focus()
    await page.keyboard.press('Shift+F10')
    const blockMenu = page.getByRole('menu', { name: 'Bloco BFS' })
    await expect(blockMenu.getByRole('menuitem', { name: 'Abrir' })).toBeVisible()
    await expect(blockMenu.getByRole('menuitem', { name: 'Marcar como feito' })).toBeVisible()
    await expect(blockMenu.getByRole('menuitem', { name: 'Novo bloco aqui' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(blockMenu).toBeHidden()
    await expect(block(page, 'BFS')).toBeFocused()

    // A right click on the empty map, away from the blocks: "Novo bloco aqui" turns the editor on
    // and makes a block where the click was, its name ready for typing. The spot has room for a
    // block around it, well inside the map (the map would scroll to show a block at its edge).
    const spot = await page.evaluate(({ x: left, y: top, width, height }) => {
      const free = (x: number, y: number) =>
        [-140, 0, 140].every((dx) =>
          [-30, 0, 30].every(
            (dy) =>
              document
                .elementFromPoint(x + dx, y + dy)
                ?.closest('[data-key], [data-control], .rm-edit-hint') === null,
          ),
        )
      for (const fy of [0.85, 0.15, 0.5]) {
        // On the left: the block's panel opens on the right.
        for (const fx of [0.2, 0.3, 0.4]) {
          const x = left + width * fx
          const y = top + height * fy
          if (free(x, y)) return { x, y }
        }
      }
      return null
    }, area)
    if (spot === null) throw new Error('no empty spot on the map')
    await page.mouse.click(spot.x, spot.y, { button: 'right' })
    const canvasMenu = page.getByRole('menu', { name: 'Ações do mapa' })
    await canvasMenu.getByRole('menuitem', { name: 'Novo bloco aqui' }).click()
    await expect(page.getByRole('button', { name: 'Salvar' })).toBeVisible()
    const field = page.getByRole('textbox', { name: 'Nome do bloco' })
    await expect(field).toBeFocused()
    await page.keyboard.type('Heaps')
    await page.keyboard.press('Enter')
    const made = block(page, 'Heaps')
    await expect(made).toBeVisible()
    const at = await center(made)
    expect(Math.abs(at.x - spot.x)).toBeLessThan(40)
    expect(Math.abs(at.y - spot.y)).toBeLessThan(40)

    // Saved with the rest, at its place.
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.getByRole('status').filter({ hasText: 'Salvo' })).toBeVisible()
    const text = (await fileText(page, 'tracks/Caminhos.md')) ?? ''
    expect(text).toMatch(/^(- |## )Heaps$/mu)
    expect(text).toMatch(/node heaps .*x=-?\d+ y=-?\d+/u)
    expect(text).toContain('- [[Grafos]]')
  })

  test('a save never overwrites a file changed elsewhere; the edits go to a copy', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await openRoadmapScreen(app)
    await page.getByRole('button', { name: 'Editar', exact: true }).click()
    await addTopic(page, 'Pesos', 'Dijkstra')

    const theirs = ROADMAP.replace('- Relaxamento', '- Relaxamento\n- Bellman-Ford')
    await writeVaultFile(page, 'tracks/Caminhos.md', theirs)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(
      page.getByText('Este roadmap mudou em outro lugar enquanto você editava'),
    ).toBeVisible()
    expect(await fileText(page, 'tracks/Caminhos.md')).toBe(theirs)

    await page.getByRole('button', { name: 'Manter as duas' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Caminhos (minha versão)' }),
    ).toBeVisible()
    const files = await vaultFiles(page)
    expect(files['tracks/Caminhos.md']?.replace(/^\d+ /u, '')).toBe(theirs)
    const copies = Object.entries(files).filter(
      ([path, text]) => path !== 'tracks/Caminhos.md' && text.includes('- Dijkstra'),
    )
    expect(copies).toHaveLength(1)
    expect(copies[0]?.[1]).toContain('Caminhos (minha versão)')
  })

  test('an old track opens as a roadmap and is written as one on its first save', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await openRoadmapScreen(app, 'Antiga')
    await expect(map(page, 'Antiga').getByRole('treeitem')).toHaveCount(2)
    await page.getByRole('button', { name: 'Editar', exact: true }).click()
    await expect(page.getByText(/formato antigo/u)).toBeVisible()
    // Opening the editor writes nothing.
    expect(await fileText(page, 'tracks/Antiga.md')).toBe(OLD_TRACK)

    await block(page, 'BFS', 'Antiga').click()
    await page.getByRole('button', { name: 'Tópico à direita' }).first().click()
    const field = page.getByRole('textbox', { name: 'Nome do bloco' })
    await field.fill('Fila')
    await field.press('Enter')
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Salvo' })).toBeVisible()
    const text = (await fileText(page, 'tracks/Antiga.md')) ?? ''
    expect(text).toContain('```roadmap')
    expect(text).toContain('[[Grafos]]')
    expect(text).toContain('[[BFS]]')
    expect(text).toContain('- Fila')
    expect(text).toContain('id: t-antiga')
  })

  test('roadmaps are grouped in categories the person makes, and a closed one stays closed', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const outside = outsideRequests(app)
    const { page } = app
    await openRoadmapScreen(app)
    // A block done: the card shows 20% (1 of 5).
    await block(page, 'BFS').click()
    await page
      .getByRole('complementary', { name: 'BFS' })
      .getByRole('button', { name: 'Feito' })
      .click()
    await expect(page.getByText('1 de 5 blocos')).toBeVisible()
    // Back to the list by the roadmap's own link.
    await page.getByRole('navigation', { name: 'Roadmaps' }).getByRole('link').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
    const card = (title: string) => page.locator('.rml-card').filter({ hasText: title })
    // Without categories, a plain grid.
    await expect(page.locator('.rml').getByRole('heading', { level: 2 })).toHaveCount(0)
    await expect(card('Caminhos')).toContainText('20%')
    await expect(card('Caminhos').getByRole('link')).toHaveAccessibleName(
      /Caminhos.*20% feito, 1 de 5 blocos/u,
    )

    // A new category, empty at first, before "Sem categoria".
    await page.getByRole('button', { name: 'Mais ações de Roadmaps' }).click()
    await page.getByRole('menuitem', { name: 'Nova categoria…' }).click()
    let dialog = page.getByRole('dialog', { name: 'Nova categoria' })
    await dialog.getByRole('textbox', { name: 'Nome da categoria' }).fill('Algo/ritmos')
    await dialog.getByRole('button', { name: 'Criar categoria' }).click()
    await expect(dialog.getByText(/sem barra/u).last()).toBeVisible()
    await dialog.getByRole('textbox', { name: 'Nome da categoria' }).fill('Algoritmos')
    await dialog.getByRole('button', { name: 'Criar categoria' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.rml').getByRole('heading', { level: 2 })).toHaveText([
      /^Algoritmos/u,
      /^Sem categoria/u,
    ])
    await expect(page.getByText('Nenhum roadmap aqui ainda.', { exact: false })).toBeVisible()

    // A roadmap moved into it from its card.
    await card('Caminhos').getByRole('button', { name: 'Mais ações de Caminhos' }).click()
    await page.getByRole('menuitem', { name: 'Mover para categoria…' }).click()
    dialog = page.getByRole('dialog', { name: 'Mover “Caminhos” para…' })
    await dialog.getByRole('radio', { name: 'Algoritmos' }).check()
    await dialog.getByRole('button', { name: 'Mover' }).click()
    await expect(dialog).toBeHidden()
    const section = page.getByRole('region', { name: 'Algoritmos' })
    await expect(section.locator('.rml-card').filter({ hasText: 'Caminhos' })).toContainText('20%')
    await expect(page.getByRole('region', { name: 'Sem categoria' })).toContainText('Antiga')
    expect(await fileText(page, 'tracks/Caminhos.md')).toBe(
      ROADMAP.replace('title: Caminhos\n', 'title: Caminhos\ncategory: "Algoritmos"\n'),
    )
    const settings = JSON.parse((await fileText(page, '.studydom/settings.json')) ?? '{}') as {
      roadmaps?: { categories?: string[] }
    }
    expect(settings.roadmaps?.categories).toEqual(['Algoritmos'])

    // Closed, it stays closed after a reload (on this device); opened again, the card is back.
    const toggle = page.getByRole('button', { name: /^Algoritmos/u })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(card('Caminhos')).toBeHidden()
    // The device has it: it is written right after the click, and a reload a few milliseconds
    // later, faster than any hand, would come before it.
    const { vaultId } = JSON.parse((await fileText(page, '.studydom/vault.json')) ?? '{}') as {
      vaultId?: string
    }
    await expect
      .poll(() => readDeviceValue(page, `roadmap-categories-collapsed:${String(vaultId)}`))
      .toEqual(['algoritmos'])
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Algoritmos/u })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    await expect(card('Caminhos')).toBeHidden()
    await expect(card('Antiga')).toBeVisible()
    await page.getByRole('button', { name: /^Algoritmos/u }).click()
    await expect(card('Caminhos')).toBeVisible()
    expect(outside).toEqual([])
  })

  test('categories are reordered, renamed and removed; a roadmap moves from its own screen', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const { page } = app
    await createVault(app)
    await writeVaultFile(
      page,
      'tracks/Caminhos.md',
      ROADMAP.replace('title: Caminhos\n', 'title: Caminhos\ncategory: Grafos\n'),
    )
    await writeVaultFile(
      page,
      'tracks/Antiga.md',
      OLD_TRACK.replace('---\nUma', 'category: Velhas\n---\nUma'),
    )
    await writeVaultFile(
      page,
      '.studydom/settings.json',
      JSON.stringify({ review: { newPerDay: 7 }, roadmaps: { categories: ['Velhas', 'Grafos'] } }),
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => {
      location.hash = '#/tracks'
    })
    const headings = page.locator('.rml').getByRole('heading', { level: 2 })
    await expect(headings).toHaveText([/^Velhas/u, /^Grafos/u])
    const settings = async () =>
      JSON.parse((await fileText(page, '.studydom/settings.json')) ?? '{}') as unknown

    // Up one place: the order is kept in the shared settings, with what else is there.
    await page.getByRole('button', { name: 'Mais ações da categoria Grafos' }).click()
    await expect(page.getByRole('menuitem', { name: 'Mover para baixo' })).toBeDisabled()
    await page.getByRole('menuitem', { name: 'Mover para cima' }).click()
    await expect(headings).toHaveText([/^Grafos/u, /^Velhas/u])
    expect(await settings()).toEqual({
      review: { newPerDay: 7 },
      roadmaps: { categories: ['Grafos', 'Velhas'] },
    })

    // A rename rewrites the roadmaps' category line.
    await page.getByRole('button', { name: 'Mais ações da categoria Grafos' }).click()
    await page.getByRole('menuitem', { name: 'Renomear…' }).click()
    let dialog = page.getByRole('dialog', { name: 'Renomear “Grafos”' })
    await dialog.getByRole('textbox', { name: 'Nome da categoria' }).fill('Velhas')
    await dialog.getByRole('button', { name: 'Salvar' }).click()
    await expect(dialog.getByText('Já existe uma categoria com esse nome.')).toBeVisible()
    await dialog.getByRole('textbox', { name: 'Nome da categoria' }).fill('Caminhos e grafos')
    await dialog.getByRole('button', { name: 'Salvar' }).click()
    await expect(dialog).toBeHidden()
    await expect(headings).toHaveText([/^Caminhos e grafos/u, /^Velhas/u])
    expect(await fileText(page, 'tracks/Caminhos.md')).toContain(
      '\ncategory: "Caminhos e grafos"\n',
    )

    // Removing a category says where its roadmaps go; the file loses only that line.
    await page.getByRole('button', { name: 'Mais ações da categoria Velhas' }).click()
    await page.getByRole('menuitem', { name: 'Apagar categoria…' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Apagar a categoria “Velhas”?' })
    await expect(confirm).toContainText('O roadmap dela vai para “Sem categoria”.')
    await confirm.getByRole('button', { name: 'Apagar categoria' }).click()
    await expect(headings).toHaveText([/^Caminhos e grafos/u, /^Sem categoria/u])
    expect(await fileText(page, 'tracks/Antiga.md')).toBe(OLD_TRACK)

    // From the roadmap's own "⋯", into a category typed there.
    await page.locator('.rml-card').filter({ hasText: 'Antiga' }).getByRole('link').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Antiga' })).toBeVisible()
    await page.getByRole('button', { name: 'Mais ações de Antiga' }).click()
    await page.getByRole('menuitem', { name: 'Mover para categoria…' }).click()
    dialog = page.getByRole('dialog', { name: 'Mover “Antiga” para…' })
    await dialog.getByRole('radio', { name: 'Nova categoria' }).check()
    await dialog.getByRole('textbox', { name: 'Nome da nova categoria' }).fill('Históricas')
    await dialog.getByRole('button', { name: 'Mover' }).click()
    await expect(page.getByText('“Antiga” foi para “Históricas”.')).toBeVisible()
    await page.getByRole('navigation', { name: 'Roadmaps' }).getByRole('link').click()
    await expect(headings).toHaveText([/^Caminhos e grafos/u, /^Históricas/u])
    expect(await settings()).toEqual({
      review: { newPerDay: 7 },
      roadmaps: { categories: ['Caminhos e grafos', 'Históricas'] },
    })
  })

  test('the list: "Continuar", a search, a filter kept on the device, and an order that hides no category', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const { page } = app
    await createVault(app)
    const mark = JSON.stringify({
      v: 1,
      device: 'web-eeeeeeeeeeee',
      id: '01JE0000000000000000000001',
      at: '2026-12-05T10:00:00.000Z',
      type: 'roadmap-node',
      track: 't-caminhos',
      node: 'bfs',
      status: 'done',
    })
    await writeVaultFile(page, 'tracks/Caminhos.md', ROADMAP)
    await writeVaultFile(page, 'tracks/Antiga.md', OLD_TRACK)
    await writeVaultFile(
      page,
      'tracks/Backend.md',
      ROADMAP.replace('id: t-caminhos', 'id: t-backend').replace(
        'title: Caminhos',
        'title: Backend',
      ),
    )
    await writeVaultFile(
      page,
      'tracks/Linux.md',
      ROADMAP.replace('id: t-caminhos', 'id: t-linux').replace('title: Caminhos', 'title: Linux'),
    )
    await writeVaultFile(page, '.studydom/log/web-eeeeeeeeeeee/2026-12.jsonl', `${mark}\n`)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => {
      location.hash = '#/tracks'
    })
    await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()

    // Where you stopped: the roadmap marked last and its next block, in words.
    const resume = page.getByRole('region', { name: 'Continuar de onde parei' })
    await expect(resume).toContainText('Caminhos')
    await expect(resume).toContainText('Próximo bloco:')
    await expect(page.getByRole('button', { name: 'Novo roadmap' })).toHaveAttribute(
      'data-variant',
      'secondary',
    )

    // Another order moves the cards and hides nothing: a new, empty category shows, with its "⋯".
    const tools = page.getByRole('group', { name: 'Organizar os roadmaps' })
    await tools.getByRole('button', { name: 'Ordem: Mexidos por último' }).click()
    await page.getByRole('menuitemradio', { name: 'Nome' }).click()
    await expect(page.locator('.rml-card-link').first()).toContainText('Antiga')
    await page.getByRole('button', { name: 'Mais ações de Roadmaps' }).click()
    await page.getByRole('menuitem', { name: 'Nova categoria…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Nova categoria' })
    await dialog.getByRole('textbox', { name: 'Nome da categoria' }).fill('Vazia')
    await dialog.getByRole('button', { name: 'Criar categoria' }).click()
    await expect(dialog).toBeHidden()
    const headings = page.locator('.rml').getByRole('heading', { level: 2 })
    await expect(headings).toHaveText([/^Vazia/u, /^Sem categoria/u])
    await expect(page.getByRole('button', { name: 'Mais ações da categoria Vazia' })).toBeVisible()

    // A filter narrows (and then an empty category steps aside), said politely; kept on reload.
    await tools.getByRole('radio', { name: 'Em andamento' }).click()
    await expect(tools.getByRole('status')).toHaveText('1 roadmap')
    await expect(headings).toHaveText([/^Sem categoria.*1 de 4 roadmaps/u])
    // The device has it: it is written right after the click, and a reload a few milliseconds
    // later, faster than any hand, would come before it.
    await expect
      .poll(() => readDeviceValue(page, 'roadmaps-list'))
      .toEqual({ filter: 'doing', sort: 'name' })
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
    await expect(tools.getByRole('radio', { name: 'Em andamento' })).toBeChecked()
    await expect(tools.getByRole('button', { name: 'Ordem: Nome' })).toBeVisible()

    // Nothing found: what was asked, and "Mostrar todos".
    await tools.getByRole('searchbox').fill('zzz')
    await expect(page.getByText('Nenhum roadmap com “zzz” em “Em andamento”.')).toBeVisible()
    await page.getByRole('button', { name: 'Mostrar todos' }).click()
    await expect(page.locator('.rml-card')).toHaveCount(4)
  })

  test('code blocks of a note run, and the note is not written', async ({ app }) => {
    test.setTimeout(150_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await writeVaultFile(
      page,
      'notes/Código.md',
      "```js\nconsole.log([3, 1, 2].toSorted())\nconsole.error('cuidado')\n```\n\n```python\nprint('olá')\nsum(range(10))\n```\n",
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const before = (await vaultFiles(page))['notes/Código.md']
    await page.evaluate(() => {
      location.hash = '#/notes/notes/C%C3%B3digo.md'
    })
    await expect(page.getByRole('heading', { level: 1, name: 'Código' })).toBeVisible()

    const blocks = page.locator('.note-code')
    await blocks.nth(0).getByRole('button', { name: 'Executar' }).click()
    await expect(blocks.nth(0).locator('[data-stream="stdout"]')).toHaveText('[1, 2, 3]\n')
    await expect(blocks.nth(0).locator('[data-stream="stderr"]')).toHaveText('cuidado\n')

    await blocks.nth(1).getByRole('button', { name: 'Executar' }).click()
    await expect(blocks.nth(1).locator('[data-stream="stdout"]')).toHaveText('olá\n', {
      timeout: 90_000,
    })
    await expect(blocks.nth(1).locator('[data-value]')).toHaveText('45')

    await blocks.nth(0).getByRole('button', { name: 'Limpar' }).click()
    await expect(blocks.nth(0).locator('.note-code-output')).toHaveCount(0)
    await expect(page.locator('.note-status')).toContainText('Salvo')
    expect((await vaultFiles(page))['notes/Código.md']).toBe(before)
    expect(outside).toEqual([])
  })
})
