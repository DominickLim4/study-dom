import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// The guides that make a course, a problem and a track, in the built app on real browser
// storage: one step at a time, a preview of the folder and files, and exactly those files
// written. A course written by hand (with its draft kept when the guide is closed), a problem with
// two cases that then runs, a track of three items picked by search and put in order by keyboard,
// then its items edited. No request leaves the app's address.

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

async function goTo(page: Page, area: string): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: area }).click()
  await expect(page.getByRole('heading', { level: 1, name: area })).toBeVisible()
}

/** The vault's files and their text (the helper puts each file's mtime before its text). */
async function vaultTexts(page: Page): Promise<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(await vaultFiles(page)).map(([path, value]) => [
      path,
      value.slice(value.indexOf(' ') + 1),
    ]),
  )
}

/** Each file the preview lists, with the text it shows. */
async function previewFiles(dialog: Locator): Promise<Record<string, string>> {
  const shown: Record<string, string> = {}
  const items = dialog.locator('details')
  for (let at = 0; at < (await items.count()); at++) {
    const item = items.nth(at)
    await item.locator('summary').click()
    const name = (await item.locator('summary').innerText()).trim()
    shown[name] = (await item.locator('pre').textContent()) ?? ''
  }
  return shown
}

/** The step heading has the focus: where a screen reader starts reading. */
async function expectStep(dialog: Locator, title: string): Promise<void> {
  const heading = dialog.getByRole('heading', { level: 3, name: title })
  await expect(heading).toBeVisible()
  await expect(heading).toBeFocused()
}

test.describe('creation guides', () => {
  test('a course written by hand: draft kept on close, preview, exactly those files', async ({
    app,
  }) => {
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await goTo(page, 'Cursos')
    await expect(
      page.getByText(/Nenhum curso ainda. .*“Novo curso” guia você passo a passo/),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Novo curso' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Novo curso' })
    await expectStep(dialog, 'Como você quer criar o curso?')
    // Going on without a choice says why, beside the step.
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Escolha um jeito')
    await dialog.getByRole('radio', { name: /Escrever eu mesmo/ }).check()
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'Sobre o curso')
    await dialog.getByRole('textbox', { name: 'Nome do curso' }).fill('Grafos do zero')
    await dialog.getByRole('radio', { name: 'iniciante' }).check()
    await dialog
      .getByRole('textbox', { name: /Apresentação/ })
      .fill('De listas a caminhos mínimos.')

    // Closing with something filled asks; keeping the draft continues where it was.
    await page.keyboard.press('Escape')
    const confirm = page.getByRole('alertdialog', { name: 'Fechar o guia?' })
    await confirm.getByRole('button', { name: 'Guardar e fechar' }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Novo curso' }).first().click()
    await expect(dialog.getByRole('textbox', { name: 'Nome do curso' })).toHaveValue(
      'Grafos do zero',
    )
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'Módulos e aulas')
    await dialog.getByRole('textbox', { name: 'Nome do módulo 1' }).fill('Fundamentos')
    await dialog.getByRole('textbox', { name: 'Nome da aula 1' }).fill('Busca em largura')
    await dialog.getByRole('button', { name: 'Adicionar aula' }).click()
    await expect(dialog.getByRole('textbox', { name: 'Nome da aula 2' })).toBeFocused()
    await page.keyboard.type('O que é um grafo')
    // The second lesson goes first, by keyboard on its handle.
    await dialog.getByRole('button', { name: /^O que é um grafo, 2 de 2: mover/ }).focus()
    await page.keyboard.press('ArrowUp')
    await expect(dialog.getByRole('textbox', { name: 'Nome da aula 1' })).toHaveValue(
      'O que é um grafo',
    )
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'Confira antes de criar')
    await expect(dialog.getByTestId('course-preview-folder')).toHaveText('courses/Grafos do zero')
    const shown = await previewFiles(dialog)
    expect(Object.keys(shown)).toEqual([
      'course.md',
      '01-o-que-e-um-grafo.md',
      '02-busca-em-largura.md',
    ])
    await dialog.getByRole('button', { name: 'Criar curso' }).click()
    await expect(dialog).toBeHidden()

    await expect(page.getByRole('heading', { level: 1, name: 'Grafos do zero' })).toBeVisible()
    await expect(page.locator('.crs-lesson')).toHaveCount(2)
    await expect(page.locator('.crs-lesson').nth(0)).toContainText('O que é um grafo')
    const files = await vaultTexts(page)
    for (const [name, text] of Object.entries(shown)) {
      expect(files[`courses/Grafos do zero/${name}`]).toBe(text)
    }
    expect(
      Object.keys(files)
        .filter((path) => path.startsWith('courses/'))
        .sort(),
    ).toEqual(
      Object.keys(shown)
        .map((name) => `courses/Grafos do zero/${name}`)
        .sort(),
    )
    expect(outside).toEqual([])
  })

  test('a problem with two cases, created as previewed, then run', async ({ app }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await goTo(page, 'Problemas')

    await page.getByRole('button', { name: 'Novo problema' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Novo problema' })
    await expectStep(dialog, 'Sobre o problema')
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await expect(dialog.getByRole('textbox', { name: 'Título' })).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    await dialog.getByRole('textbox', { name: 'Título' }).fill('Dobro')
    await dialog.getByRole('radio', { name: 'Fácil' }).check()
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'O enunciado')
    await dialog.getByRole('textbox', { name: /Enunciado/ }).fill('Devolva o **dobro** de `n`.')
    await expect(
      dialog.getByRole('region', { name: 'Como vai ficar' }).locator('strong'),
    ).toHaveText('dobro')
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'A função')
    await dialog.getByRole('radio', { name: 'JavaScript' }).check()
    await dialog.getByRole('textbox', { name: 'Nome da função' }).fill('dobro')
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'Casos de teste')
    await dialog.getByRole('textbox', { name: 'Argumentos do caso 1' }).fill('21')
    // A cell that is not JSON says why, next to it, and holds the step.
    const expected = dialog.getByRole('textbox', { name: 'Resultado esperado do caso 1' })
    await expected.fill("'x'")
    await expect(expected).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByText('Textos em JSON usam aspas duplas: "texto".')).toBeVisible()
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Um caso tem um valor a corrigir.')
    await expected.fill('42')
    await dialog.getByRole('button', { name: 'Adicionar caso' }).click()
    await expect(dialog.getByRole('textbox', { name: 'Nome do caso 2' })).toBeFocused()
    await page.keyboard.type('zero')
    await dialog.getByRole('textbox', { name: 'Argumentos do caso 2' }).fill('0')
    await dialog.getByRole('textbox', { name: 'Resultado esperado do caso 2' }).fill('0')
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'Confira antes de criar')
    await expect(dialog.getByTestId('problem-preview-folder')).toHaveText('problems/Dobro')
    await expect(dialog.getByText('dobro(21) → 42')).toBeVisible()
    const shown = await previewFiles(dialog)
    expect(Object.keys(shown)).toEqual(['problem.md', 'tests.json', 'solutions/solucao.js'])
    await dialog.getByRole('button', { name: 'Criar problema' }).click()
    await expect(dialog).toBeHidden()

    const files = await vaultTexts(page)
    for (const [name, text] of Object.entries(shown)) {
      expect(files[`problems/Dobro/${name}`]).toBe(text)
    }

    const pane = page
      .locator('.prob-ws')
      .filter({ has: page.getByRole('heading', { name: 'Dobro' }) })
    await expect(pane.getByText('Primeiros passos')).toBeVisible()
    await expect(pane.locator('.prob-case')).toHaveCount(2)
    const editor = pane.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText('function dobro(n) {\n  return n * 2\n}')
    await pane.getByRole('button', { name: 'Executar', exact: true }).click()
    await expect(pane.locator('.prob-run-headline')).toContainText('Todos os 2 casos passaram.')
    await pane.getByRole('button', { name: 'Entendi' }).click()
    await expect(pane.getByText('Primeiros passos')).toHaveCount(0)
    expect(outside).toEqual([])
  })

  test('a track of three items picked and reordered, then its items edited', async ({ app }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await writeVaultFile(page, 'notes/Grafos.md', '---\nid: n-grafos\n---\nVértices e arestas.\n')
    await writeVaultFile(page, 'notes/Heap.md', '---\nid: n-heap\n---\nÁrvore quase completa.\n')
    await writeVaultFile(
      page,
      'problems/Ilhas/problem.md',
      '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\n---\n## Enunciado\n\nContar ilhas.\n',
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await goTo(page, 'Trilhas')

    await page.getByRole('button', { name: 'Nova trilha' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Nova trilha' })
    await expectStep(dialog, 'Dê um nome à trilha')
    await dialog.getByRole('textbox', { name: 'Nome da trilha' }).fill('Grafos do zero')
    await dialog.getByRole('textbox', { name: /Descrição/ }).fill('Do básico até as ilhas.')
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'Escolha os itens')
    const search = dialog.getByRole('searchbox', { name: /Buscar notas/ })
    for (const [query, title] of [
      ['ilhas', 'Ilhas'],
      ['heap', 'Heap'],
      ['grafos', 'Grafos'],
    ] as const) {
      await search.fill(query)
      await dialog.getByRole('button', { name: `Adicionar ${title}` }).click()
    }
    const picked = dialog.getByRole('list', { name: 'Itens da trilha, na ordem' })
    await expect(picked.getByRole('listitem')).toHaveCount(3)
    const titles = picked.locator('.trk-result-title')
    // Grafos first, dragged by its handle above the first row.
    await picked
      .getByRole('button', { name: /^Grafos, 3 de 3: mover/ })
      .dragTo(picked.getByRole('listitem').first(), { targetPosition: { x: 40, y: 4 } })
    await expect(titles).toHaveText(['Grafos', 'Ilhas', 'Heap'])
    // By keyboard on a handle: Heap up, then down again; the handle keeps the focus.
    await picked.getByRole('button', { name: /^Heap, 3 de 3: mover/ }).focus()
    await page.keyboard.press('ArrowUp')
    await expect(titles).toHaveText(['Grafos', 'Heap', 'Ilhas'])
    await expect(picked.getByRole('button', { name: /^Heap, 2 de 3: mover/ })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(titles).toHaveText(['Grafos', 'Ilhas', 'Heap'])
    await dialog.getByRole('button', { name: 'Continuar' }).click()

    await expectStep(dialog, 'Confira antes de criar')
    await expect(dialog.getByTestId('track-preview-path')).toHaveText('tracks/Grafos do zero.md')
    await dialog.locator('summary').click()
    const text = (await dialog.locator('pre').textContent()) ?? ''
    expect(text).toMatch(
      /Do básico até as ilhas\.\n\n- \[\[Grafos\]\]\n- \[\[Ilhas\]\]\n- \[\[Heap\]\]\n$/u,
    )
    await dialog.getByRole('button', { name: 'Criar trilha' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos do zero' })).toBeVisible()
    expect((await vaultTexts(page))['tracks/Grafos do zero.md']).toBe(text)
    const items = page.locator('.trk-item')
    await expect(items).toHaveCount(3)
    await expect(items.nth(0)).toContainText('Grafos')
    await expect(items.nth(1)).toContainText('Problema')

    // Editing the items: Heap goes away; only the list lines change.
    await page.getByRole('button', { name: 'Editar itens' }).click()
    const edit = page.getByRole('dialog', { name: /Editar itens/ })
    await expectStep(edit, 'Escolha os itens')
    await edit.getByRole('button', { name: 'Remover Heap' }).click()
    await edit.getByRole('button', { name: 'Continuar' }).click()
    await edit.getByRole('button', { name: 'Salvar itens' }).click()
    await expect(edit).toBeHidden()
    await expect(items).toHaveCount(2)
    expect((await vaultTexts(page))['tracks/Grafos do zero.md']).toBe(
      text.replace('- [[Heap]]\n', ''),
    )
    expect(outside).toEqual([])
  })
})
