import type { Page } from '@playwright/test'
import { expect, test, writeVaultFile, type AppFixture } from './app/fixtures'

// How a person finds their way: the sidebar's tree of their own notes (and every file, by choice),
// the "Novo" menu that makes anything, the ways into the files of courses, problems and tracks
// without the tree, and the first steps after a vault is created.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const files: Record<string, string> = {
  'notes/Grafos.md': '---\nid: n-grafos\n---\nVértices e arestas.\n',
  'notes/estruturas/Heaps.md': 'Um heap binário.\n',
  'daily/2026-12-01.md': 'Ontem.\n',
  'drawings/Fila.excalidraw': JSON.stringify({
    type: 'excalidraw',
    version: 2,
    elements: [],
    appState: {},
    files: {},
  }),
  'attachments/bfs.png': 'png',
  'Leia-me.md': 'Uma nota fora de notes/.\n',
  'problems/Ilhas/problem.md':
    '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\n---\n## Enunciado\n\nContar ilhas.\n',
  'problems/Ilhas/tests.json': JSON.stringify({
    v: 1,
    entry: 'ilhas',
    cases: [{ id: 'c1', args: [[1]], expected: 1 }],
  }),
  'courses/grafos/course.md':
    '---\ntype: course\nid: c-grafos\ntitle: "Grafos"\nlevel: "iniciante"\nlanguage: pt\n---\nUm curso curto.\n\n## Fundamentos\n\n- [[01-introducao|Introdução]]\n',
  'courses/grafos/01-introducao.md':
    '---\ntype: lesson\nid: l-intro\ncourse: c-grafos\ntitle: "Introdução"\n---\nUm grafo tem vértices e arestas.\n',
  'tracks/Grafos do zero.md':
    '---\ntype: track\nid: t-grafos\ntitle: Grafos do zero\n---\n- [[Grafos]]\n- [[Ilhas]]\n',
}

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function vaultWithEverything(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await createVault(page)
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return page
}

function names(page: Page, tree: string) {
  return page
    .getByRole('tree', { name: tree })
    .getByRole('treeitem')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-path')))
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

function newMenu(page: Page) {
  return page.getByRole('button', { name: 'Novo', exact: true })
}

/** Chooses an item of "Novo": by its whole name, or by a pattern (a shortcut follows a label). */
async function choose(page: Page, item: string | RegExp): Promise<void> {
  await newMenu(page).click()
  await page
    .getByRole('menuitem', typeof item === 'string' ? { name: item, exact: true } : { name: item })
    .click()
}

test.describe('the sidebar tree', () => {
  test('shows the person’s notes by default, and every file by choice, remembered', async ({
    app,
  }) => {
    const page = await vaultWithEverything(app)

    // The notes view: the inside of notes/, the daily notes and the drawings by their names,
    // a note kept outside notes/; no course, problem, track or attachment.
    const mine = page.getByRole('tree', { name: 'Minhas notas' })
    await expect(mine.getByRole('treeitem', { name: 'Grafos', exact: true })).toBeVisible()
    await expect
      .poll(() => names(page, 'Minhas notas'))
      .toEqual(['daily', 'drawings', 'notes/estruturas', 'notes/Grafos.md', 'Leia-me.md'])
    await expect(mine.getByRole('treeitem', { name: 'Diário' })).toBeVisible()
    await expect(mine.getByRole('treeitem', { name: 'Desenhos' })).toBeVisible()
    await mine.getByRole('treeitem', { name: 'Desenhos' }).click()
    await expect(mine.getByRole('treeitem', { name: 'Fila', exact: true })).toBeVisible()

    // "Todos os arquivos", from the tree's options, shows the whole vault.
    await page.getByRole('button', { name: 'Opções de Minhas notas' }).click()
    await page.getByRole('menuitemradio', { name: /^Todos os arquivos/ }).click()
    const all = page.getByRole('tree', { name: 'Todos os arquivos' })
    await expect(all.getByRole('treeitem', { name: 'courses', exact: true })).toBeVisible()
    for (const name of ['attachments', 'problems', 'tracks', 'notes', 'daily', 'drawings']) {
      await expect(all.getByRole('treeitem', { name, exact: true })).toBeVisible()
    }

    // Remembered on the device.
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(all.getByRole('treeitem', { name: 'courses', exact: true })).toBeVisible()

    // And back.
    await page.getByRole('button', { name: 'Opções de Todos os arquivos' }).click()
    await expect(page.getByRole('menuitemradio', { name: /^Todos os arquivos/ })).toBeChecked()
    await page.getByRole('menuitemradio', { name: /^Minhas notas/ }).click()
    await expect(mine.getByRole('treeitem', { name: 'Grafos', exact: true })).toBeVisible()
    await expect(mine.getByRole('treeitem', { name: 'courses', exact: true })).toHaveCount(0)
  })

  test('reaches a course’s file, a problem’s statement and a track’s note without the tree', async ({
    app,
  }) => {
    const page = await vaultWithEverything(app)
    const nav = page.getByRole('navigation', { name: 'Principal' })

    // The course's own file, from the course, and back.
    await nav.getByRole('link', { name: 'Cursos' }).click()
    await page.locator('.crs-card').filter({ hasText: 'Grafos' }).locator('a.crs-card-link').click()
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await page.getByRole('menuitem', { name: 'Abrir no editor de notas' }).click()
    await expect(page.getByRole('textbox', { name: /^Texto da nota/ })).toContainText(
      'Um curso curto.',
    )
    await expect(nav.getByRole('link', { name: 'Cursos' })).toHaveAttribute('aria-current', 'page')
    await page.getByRole('link', { name: 'Voltar ao curso' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos' })).toBeVisible()

    // The problem's statement, from its workspace; the workspace's way back to the list.
    await go(page, '#/problems/Ilhas')
    await expect(page.getByRole('heading', { level: 1, name: 'Ilhas' }).first()).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Texto da nota Ilhas' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Texto da nota Ilhas' })).toContainText(
      'Contar ilhas.',
    )
    await page.getByRole('link', { name: 'Problemas', exact: true }).last().click()
    await expect(page.getByRole('heading', { level: 1, name: 'Problemas' })).toBeVisible()

    // The roadmap's note, from the roadmap.
    await nav.getByRole('link', { name: 'Roadmaps' }).click()
    await page.locator('.rml-card').filter({ hasText: 'Grafos do zero' }).getByRole('link').click()
    await page.getByRole('button', { name: 'Mais ações de Grafos do zero' }).click()
    await page.getByRole('menuitem', { name: 'Editar arquivo' }).click()
    await expect(page.getByRole('textbox', { name: 'Texto da nota Grafos do zero' })).toContainText(
      'Grafos',
    )
    await expect(page.getByRole('link', { name: 'Abrir o roadmap' })).toBeVisible()
  })
})

test.describe('the Novo menu', () => {
  test('makes each kind of thing', async ({ app }) => {
    test.setTimeout(90_000)
    const { page } = app
    await app.open()
    await createVault(page)

    await choose(page, 'Nota')
    await expect(page.getByRole('heading', { level: 1, name: 'Sem título' })).toBeVisible()

    await choose(page, 'Tarefa')
    await expect(page.getByRole('textbox', { name: 'Tarefa' })).toBeFocused()
    await page.keyboard.press('Escape')

    await choose(page, 'Desenho')
    await expect(page).toHaveURL(/#\/desenhos\/drawings\/Desenho\.excalidraw$/)

    await choose(page, 'Problema')
    await expect(page.getByRole('dialog', { name: 'Novo problema' })).toBeVisible()
    await page.keyboard.press('Escape')

    await choose(page, 'Curso')
    await expect(page.getByRole('dialog', { name: 'Novo curso' })).toBeVisible()
    await page.keyboard.press('Escape')

    await choose(page, 'Importar curso ou problema…')
    await expect(page.getByRole('dialog', { name: 'Importar cursos e problemas' })).toBeVisible()
    await page.keyboard.press('Escape')

    await choose(page, 'Roadmap')
    const roadmap = page.getByRole('dialog', { name: 'Novo roadmap' })
    await roadmap.getByRole('radio', { name: /Em branco/ }).check()
    await roadmap.getByRole('button', { name: 'Continuar' }).click()
    await roadmap.getByLabel('Nome do roadmap').fill('Plano')
    await roadmap.getByRole('button', { name: 'Continuar' }).click()
    await roadmap.getByRole('button', { name: 'Criar roadmap' }).click()
    await expect(page).toHaveURL(/#\/tracks\/Plano\.md$/)

    await choose(page, 'Pasta')
    const name = page.getByRole('textbox', { name: 'Nome da nova pasta' })
    await expect(name).toBeFocused()
    await page.keyboard.type('estruturas')
    await page.keyboard.press('Enter')
    await expect(
      page
        .getByRole('tree', { name: 'Minhas notas' })
        .getByRole('treeitem', { name: 'estruturas' }),
    ).toBeFocused()

    await choose(page, /^Nota de hoje/)
    await expect(page.getByRole('heading', { level: 1, name: /^\d{4}-\d{2}-\d{2}$/ })).toBeVisible()
  })
})

test.describe('the first steps', () => {
  test('appear once after the vault is created, and stay dismissed', async ({ app }) => {
    const { page } = app
    await app.open()
    await createVault(page)

    const steps = page.getByRole('region', { name: 'Primeiros passos' })
    await expect(steps).toBeVisible()
    await expect(steps.getByRole('listitem')).toHaveText([
      'Escreva sua primeira nota',
      'Crie um pacote de flashcards',
      'Faça uma revisão',
    ])
    await steps.getByRole('button', { name: 'Escreva sua primeira nota' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Sem título' })).toBeVisible()

    // Back on Início, the step that happened is ticked and no longer a button.
    await page.getByRole('navigation').getByRole('link', { name: 'Início' }).click()
    await expect(steps).toBeVisible()
    await expect(steps.getByRole('listitem').first()).toHaveText(
      'Escreva sua primeira nota (feito)',
    )
    await expect(steps.getByRole('button', { name: 'Escreva sua primeira nota' })).toHaveCount(0)
    await steps.getByRole('button', { name: 'Dispensar' }).click()
    await expect(steps).toHaveCount(0)

    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Primeiros passos' })).toHaveCount(0)
  })

  test('stay dismissed after a reload right away, even when the device is slow to save', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await createVault(page)
    const steps = page.getByRole('region', { name: 'Primeiros passos' })
    await expect(steps).toBeVisible()

    // A busy disk: another write holds the device store for a moment, so the dismissal queues
    // behind it. The panel goes away only once the dismissal is saved.
    await page.evaluate(async () => {
      const databases = await indexedDB.databases()
      const name = databases.map((d) => d.name ?? '').find((n) => n.endsWith('-local'))
      if (name === undefined) throw new Error('no device store')
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name)
        request.onsuccess = () => {
          resolve(request.result)
        }
        request.onerror = () => {
          reject(request.error ?? new Error('open failed'))
        }
      })
      const store = db.transaction('values', 'readwrite').objectStore('values')
      const until = performance.now() + 1000
      const keepBusy = () => {
        if (performance.now() < until) store.get('busy').onsuccess = keepBusy
      }
      keepBusy()
    })
    await steps.getByRole('button', { name: 'Dispensar' }).click()
    await expect(steps).toHaveCount(0)

    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Primeiros passos' })).toHaveCount(0)
  })
})
