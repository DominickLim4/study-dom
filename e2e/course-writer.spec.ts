import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// The course screen's write mode in the built app: a course made by the guide opens to be written;
// modules and lessons are added from the topics; the text is formatted from the fixed toolbar; an
// image is stored with the course (and a file that is not one is refused, in words); a question
// goes in by its form and is answered in reading mode; a lesson renamed keeps its file and links;
// lessons move by dragging and by keyboard; a removal is undone; text typed just before leaving
// a lesson is on disk after a reload; and a lesson changed elsewhere keeps both texts.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DIR = 'courses/Algoritmos'
// A 1×1 PNG, synthetic.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

/** The text of a vault file (vaultFiles prefixes each with its time). */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  const files = await vaultFiles(page)
  const value = files[path]
  return value === undefined ? undefined : value.slice(value.indexOf(' ') + 1)
}

const structure = (page: Page) => page.getByRole('navigation', { name: 'Estrutura do curso' })
const editor = (page: Page) => page.getByRole('textbox', { name: /^Texto da nota/ })
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Formatação do texto' })
const lessonLink = (page: Page, name: string) =>
  structure(page).getByRole('link', { name, exact: true })

/** The course guide, written by hand: one module, one lesson. */
async function createCourse(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: 'Cursos' }).first().click()
  await page.getByRole('button', { name: 'Novo curso' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Novo curso' })
  await dialog.getByRole('radio', { name: /Escrever eu mesmo/ }).check()
  await dialog.getByRole('button', { name: 'Continuar' }).click()
  await dialog.getByRole('textbox', { name: 'Nome do curso' }).fill('Algoritmos')
  await dialog.getByRole('button', { name: 'Continuar' }).click()
  await dialog.getByRole('textbox', { name: 'Nome do módulo 1' }).fill('Base')
  await dialog.getByRole('textbox', { name: 'Nome da aula 1' }).fill('Introdução')
  await dialog.getByRole('button', { name: 'Continuar' }).click()
  await dialog.getByRole('button', { name: 'Criar curso' }).click()
  await expect(dialog).toBeHidden()
}

/** Types a name in the row the topics opened for it, and saves it with Enter. */
async function typeName(page: Page, label: string, name: string): Promise<void> {
  const field = structure(page).getByRole('textbox', { name: label })
  await expect(field).toBeFocused()
  await field.fill(name)
  await field.press('Enter')
}

/** Puts the caret at the end of the lesson's text (the same keys differ by system). */
async function toEnd(page: Page): Promise<void> {
  // Arriving at a lesson takes the keyboard to its heading a frame later: wait out that move.
  await expect(async () => {
    await editor(page).evaluate((element) => {
      element.focus()
      const range = document.createRange()
      range.selectNodeContents(element)
      range.collapse(false)
      const selection = getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
    await expect(editor(page)).toBeFocused({ timeout: 300 })
    await page.waitForTimeout(100)
    await expect(editor(page)).toBeFocused({ timeout: 100 })
  }).toPass()
}

async function waitSaved(page: Page): Promise<void> {
  await expect(page.locator('.crs-write-states .note-status')).toHaveAttribute(
    'data-state',
    'saved',
  )
}

test.describe('writing a course', () => {
  test('from the guide to lessons written, formatted, illustrated, with a question', async ({
    app,
  }) => {
    test.setTimeout(150_000)
    const page = await createVault(app)
    await createCourse(page)

    // ---- the guide ends in write mode, at the first lesson -------------------------------------
    await expect(page).toHaveURL(/#\/courses\/Algoritmos\/01-introducao\?escrever$/)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Escrevendo a aula 1 de 1' }),
    ).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Título da aula' })).toHaveValue('Introdução')
    // The mode lives in the course's "⋯" menu; the bar says it quietly and offers the way back.
    await expect(page.locator('.crs-reader-editing-mark')).toHaveText('Escrevendo')
    await expect(page.getByRole('button', { name: 'Voltar a ler' })).toBeVisible()
    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await expect(page.getByRole('menuitemradio', { name: 'Escrever', exact: true })).toBeChecked()
    await expect(page.getByRole('menuitemradio', { name: 'Ler', exact: true })).not.toBeChecked()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
    await expect(editor(page)).toBeVisible()

    // ---- a module, then two lessons in it ---------------------------------------------------------
    await structure(page).getByRole('button', { name: 'Novo módulo' }).click()
    await typeName(page, 'Nome do módulo', 'Grafos')
    await expect(structure(page).getByRole('button', { name: /^Grafos/ })).toBeVisible()
    await structure(page).getByRole('button', { name: 'Ações do módulo Grafos' }).click()
    await page.getByRole('menuitem', { name: 'Nova aula em Grafos' }).click()
    await typeName(page, 'Título da nova aula', 'Busca em largura')
    await expect(page).toHaveURL(/\/02-busca-em-largura\?escrever$/)
    await expect(page.getByRole('textbox', { name: 'Título da aula' })).toHaveValue(
      'Busca em largura',
    )
    await structure(page).getByRole('button', { name: 'Nova aula' }).click()
    await typeName(page, 'Título da nova aula', 'Busca em profundidade')
    await expect(page).toHaveURL(/\/03-busca-em-profundidade\?escrever$/)
    let outline = (await fileText(page, `${DIR}/course.md`)) ?? ''
    expect(outline).toMatch(
      /## Base\n\n- \[\[01-introducao\|Introdução\]\]\n\n## Grafos\n\n- \[\[02-busca-em-largura\|Busca em largura\]\]\n- \[\[03-busca-em-profundidade\|Busca em profundidade\]\]/u,
    )

    // ---- text with formatting from the toolbar ---------------------------------------------------
    await lessonLink(page, 'Busca em largura').click()
    await expect(page).toHaveURL(/\/02-busca-em-largura\?escrever$/)
    await toEnd(page)
    await page.keyboard.press('Enter')
    await toolbar(page)
      .getByRole('button', { name: /^Nível do texto/ })
      .click()
    await page.getByRole('menuitemradio', { name: 'Título 2' }).click()
    await expect(editor(page)).toBeFocused()
    await page.keyboard.type('A fronteira')
    await page.keyboard.press('Enter')
    await page.keyboard.type('A busca usa uma ')
    await toolbar(page).getByRole('button', { name: 'Negrito' }).click()
    await page.keyboard.type('fila')
    await toolbar(page).getByRole('button', { name: 'Negrito' }).click()
    await page.keyboard.type('.')
    await page.keyboard.press('Enter')
    await toolbar(page).getByRole('button', { name: 'Lista com marcadores' }).click()
    await page.keyboard.type('vértice inicial')
    await waitSaved(page)
    let lesson = (await fileText(page, `${DIR}/02-busca-em-largura.md`)) ?? ''
    expect(lesson).toContain('## A fronteira\n')
    expect(lesson).toContain('A busca usa uma **fila**.')
    expect(lesson).toContain('- vértice inicial')

    // ---- an image, stored with the course; a file that is not one is refused, in words -----------
    await toolbar(page).getByRole('button', { name: 'Imagem' }).click()
    let dialog = page.getByRole('dialog', { name: 'Inserir imagem' })
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'notas.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('não sou imagem'),
    })
    await dialog.getByRole('button', { name: 'Inserir imagem' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Esse tipo de arquivo não é aceito')
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'grafo.png',
      mimeType: 'image/png',
      buffer: PNG,
    })
    await dialog
      .getByRole('textbox', { name: 'Descrição para quem não vê a imagem' })
      .fill('Grafo de exemplo')
    await dialog.getByRole('button', { name: 'Inserir imagem' }).click()
    await expect(dialog).toBeHidden()
    await expect(editor(page).locator('img[alt="Grafo de exemplo"]')).toBeVisible()
    await waitSaved(page)
    lesson = (await fileText(page, `${DIR}/02-busca-em-largura.md`)) ?? ''
    expect(lesson).toContain('![[./assets/grafo.png|Grafo de exemplo]]')
    expect(await fileText(page, `${DIR}/assets/grafo.png`)).toBeDefined()

    // ---- a question by its form, answered in reading mode ------------------------------------------
    await toEnd(page)
    await toolbar(page).getByRole('button', { name: 'Inserir uma atividade' }).click()
    await page.getByRole('menuitem', { name: 'Pergunta de múltipla escolha' }).click()
    dialog = page.getByRole('dialog', { name: 'Nova pergunta de múltipla escolha' })
    await dialog.getByRole('button', { name: 'Inserir' }).click()
    await expect(dialog.getByText('Escreva este campo').first()).toBeVisible()
    await dialog.getByRole('textbox', { name: 'Pergunta' }).fill('O que guarda a fronteira?')
    await dialog.getByRole('textbox', { name: 'Opção 1', exact: true }).fill('Uma fila')
    await dialog.getByRole('textbox', { name: 'Opção 2', exact: true }).fill('Uma pilha')
    await dialog.getByRole('button', { name: 'Inserir' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.crs-act[data-kind="quiz"]')).toContainText(
      'O que guarda a fronteira?',
    )
    await waitSaved(page)
    lesson = (await fileText(page, `${DIR}/02-busca-em-largura.md`)) ?? ''
    expect(lesson).toMatch(/```quiz\nid: q-[0-9A-Z]+\nquestion: O que guarda a fronteira\?\n/u)

    await page.getByRole('button', { name: 'Mais ações do curso' }).click()
    await page.getByRole('menuitemradio', { name: 'Ler', exact: true }).click()
    await expect(page).toHaveURL(/\/02-busca-em-largura$/)
    const reading = page.getByRole('document', { name: 'Texto da aula Busca em largura' })
    await expect(reading).toContainText('A busca usa uma fila.')
    await reading
      .getByRole('checkbox', { name: 'Uma fila' })
      .or(reading.getByRole('radio', { name: 'Uma fila' }))
      .click()
    await reading.getByRole('button', { name: 'Verificar' }).click()
    await expect(reading.getByText('Certo.')).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/02-busca-em-largura\?escrever$/)
    await expect(editor(page)).toBeVisible()

    // ---- renaming keeps the file, so links still lead to the lesson ---------------------------------
    await writeVaultFile(page, 'notes/Links.md', 'Veja [[02-busca-em-largura]].\n')
    const title = page.getByRole('textbox', { name: 'Título da aula' })
    await title.fill('BFS')
    await title.press('Enter')
    await expect(lessonLink(page, 'BFS')).toBeVisible()
    outline = (await fileText(page, `${DIR}/course.md`)) ?? ''
    expect(outline).toContain('- [[02-busca-em-largura|BFS]]')
    lesson = (await fileText(page, `${DIR}/02-busca-em-largura.md`)) ?? ''
    expect(lesson).toContain('title: "BFS"')
    expect(await fileText(page, 'notes/Links.md')).toBe('Veja [[02-busca-em-largura]].\n')

    // ---- moving: dragged into another module, then one place by keyboard ------------------------------
    // Dropped on the module's name: the lesson goes to the start of Base. (WebKit's synthetic
    // drag is sometimes lost before it starts; dropping again at the same place changes nothing.)
    await expect(async () => {
      await structure(page)
        .getByRole('button', { name: 'Mover Busca em profundidade' })
        .dragTo(structure(page).getByRole('button', { name: /^Base/ }))
      await expect(structure(page).getByRole('list', { name: 'Base' })).toContainText(
        'Busca em profundidade',
        { timeout: 3000 },
      )
    }).toPass({ timeout: 20_000 })
    expect((await fileText(page, `${DIR}/course.md`)) ?? '').toMatch(
      /## Base\n\n- \[\[03-busca-em-profundidade\|Busca em profundidade\]\]\n- \[\[01-introducao/u,
    )
    await expect(structure(page).getByRole('list', { name: 'Base' })).toContainText(
      'Busca em profundidade',
    )
    const handle = structure(page).getByRole('button', { name: 'Mover Busca em profundidade' })
    await handle.focus()
    await page.keyboard.press('ArrowDown')
    await expect
      .poll(async () => (await fileText(page, `${DIR}/course.md`)) ?? '')
      .toMatch(/- \[\[01-introducao\|Introdução\]\]\n- \[\[03-busca-em-profundidade/u)
    await expect(
      structure(page).getByRole('button', { name: 'Mover Busca em profundidade' }),
    ).toBeFocused()

    // ---- removed, then undone ------------------------------------------------------------------------
    await expect(structure(page).getByRole('status')).toContainText('Aula movida')
    // By keyboard: after a synthetic drag, WebKit sends no pointer events to open a menu with.
    await structure(page).getByRole('button', { name: 'Ações da aula Introdução' }).press('Enter')
    await page.getByRole('menuitem', { name: 'Mover para a lixeira' }).press('Enter')
    await expect(structure(page).getByRole('status')).toContainText('foi para a lixeira')
    await expect(lessonLink(page, 'Introdução')).toHaveCount(0)
    await structure(page).getByRole('button', { name: 'Desfazer' }).click()
    await expect(lessonLink(page, 'Introdução')).toBeVisible()
    expect(await fileText(page, `${DIR}/01-introducao.md`)).toBeDefined()
  })

  test('text typed just before leaving a lesson is on disk after a reload (L7)', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    await createCourse(page)
    await expect(editor(page)).toBeVisible()
    await structure(page).getByRole('button', { name: 'Nova aula' }).click()
    await typeName(page, 'Título da nova aula', 'Segunda')
    await expect(page).toHaveURL(/\/02-segunda\?escrever$/)

    // Typed, and away at once: to the other lesson, then a reload.
    await lessonLink(page, 'Introdução').click()
    await expect(page).toHaveURL(/\/01-introducao\?escrever$/)
    await toEnd(page)
    await page.keyboard.type(' Escrito e logo trocado de aula.')
    await lessonLink(page, 'Segunda').click()
    await expect(page).toHaveURL(/\/02-segunda\?escrever$/)
    await toEnd(page)
    await page.keyboard.type(' Escrito e logo recarregado.')
    await page.reload()
    await expect(editor(page)).toBeVisible()
    await expect
      .poll(async () => (await fileText(page, `${DIR}/01-introducao.md`)) ?? '')
      .toContain('Escrito e logo trocado de aula.')
    await expect
      .poll(async () => (await fileText(page, `${DIR}/02-segunda.md`)) ?? '')
      .toContain('Escrito e logo recarregado.')

    // Switching to reading saves first: the text read is the text typed.
    await toEnd(page)
    await page.keyboard.type(' E visto em seguida.')
    await page.getByRole('button', { name: 'Voltar a ler' }).click()
    await expect(page.getByRole('document', { name: 'Texto da aula Segunda' })).toContainText(
      'E visto em seguida.',
    )
  })

  test('a lesson or the course changed elsewhere: said, and nothing is lost', async ({ app }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    await createCourse(page)
    await expect(editor(page)).toBeVisible()
    await waitSaved(page)

    // The lesson's file changes behind the app; the text typed meanwhile stays, with the choice.
    const path = `${DIR}/01-introducao.md`
    const before = (await fileText(page, path)) ?? ''
    await writeVaultFile(page, path, before.replace('Introdução', 'Introdução (outra aba)'))
    await toEnd(page)
    await page.keyboard.type(' Minha frase.')
    const banner = page.getByRole('status').filter({ hasText: 'mudou em outro lugar' })
    await expect(banner).toBeVisible()
    await expect(editor(page)).toContainText('Minha frase.')
    await banner.getByRole('button', { name: 'Manter as duas' }).click()
    await expect
      .poll(async () =>
        Object.entries(await vaultFiles(page)).some(
          ([name, text]) => name.includes('(conflito') && text.includes('Minha frase.'),
        ),
      )
      .toBe(true)
    expect(await fileText(page, path)).toContain('Introdução (outra aba)')

    // course.md changes behind the app: a structure change is refused and says why.
    const course = (await fileText(page, `${DIR}/course.md`)) ?? ''
    await writeVaultFile(page, `${DIR}/course.md`, `${course}\n## Feito por fora\n`)
    await structure(page).getByRole('button', { name: 'Novo módulo' }).click()
    await typeName(page, 'Nome do módulo', 'Novo')
    await expect(structure(page).getByRole('alert')).toContainText('O curso mudou fora daqui')
    expect(await fileText(page, `${DIR}/course.md`)).toBe(`${course}\n## Feito por fora\n`)
  })

  test('a course without lessons starts with its first one; Backspace in reading stays put', async ({
    app,
  }) => {
    test.setTimeout(60_000)
    const page = await createVault(app)
    await writeVaultFile(
      page,
      `${DIR}/course.md`,
      ['---', 'type: course', 'id: c-alg', 'title: "Algoritmos"', '---', 'Um curso novo.', ''].join(
        '\n',
      ),
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await page.evaluate(() => {
      location.hash = '#/courses/Algoritmos?escrever'
    })
    await expect(
      page.getByRole('heading', { level: 2, name: 'Um curso começa pela primeira aula' }),
    ).toBeVisible()
    await page.getByRole('textbox', { name: 'Título da aula' }).fill('Primeira')
    await page.getByRole('button', { name: 'Adicionar a primeira aula' }).click()
    await expect(page).toHaveURL(/\/01-primeira\?escrever$/)
    await expect(editor(page)).toBeVisible()

    // Reading: Backspace on the text never goes back in history.
    await page.getByRole('button', { name: 'Voltar a ler' }).click()
    await expect(page).toHaveURL(/\/01-primeira$/)
    const reading = page.getByRole('document', { name: 'Texto da aula Primeira' })
    await reading.click()
    await page.keyboard.press('Backspace')
    await page.waitForTimeout(300)
    await expect(page).toHaveURL(/\/01-primeira$/)
  })

  test('"Voltar a ler" waiting on a save does not undo a link followed meanwhile', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    await createCourse(page)
    await expect(editor(page)).toBeVisible()
    await waitSaved(page)

    // Every file write of the page is held at its last step until released.
    await page.evaluate(() => {
      const held = window as unknown as { release?: () => void }
      const gate = new Promise<void>((resolve) => {
        held.release = resolve
      })
      const proto = FileSystemWritableFileStream.prototype
      // Kept unbound on purpose: called below with each stream as `this`.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const close = proto.close
      proto.close = async function (this: FileSystemWritableFileStream) {
        await gate
        return close.call(this)
      }
    })
    await toEnd(page)
    await page.keyboard.type(' Digitado antes de sair.')
    await page.getByRole('button', { name: 'Voltar a ler' }).click()
    // The save is held: still writing. The person goes to the course meanwhile.
    await expect(page.getByRole('button', { name: 'Voltar a ler' })).toBeVisible()
    await page
      .getByRole('navigation', { name: 'Onde você está' })
      .getByRole('link', { name: 'Algoritmos', exact: true })
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Algoritmos' })).toBeVisible()
    await expect(page).toHaveURL(/#\/courses\/Algoritmos(\?escrever)?$/)

    await page.evaluate(() => {
      ;(window as unknown as { release: () => void }).release()
    })
    // The save lands; the switch that waited for it does not take the person back to the lesson.
    await expect
      .poll(async () => (await fileText(page, `${DIR}/01-introducao.md`)) ?? '')
      .toContain('Digitado antes de sair.')
    await page.waitForTimeout(500)
    await expect(page).toHaveURL(/#\/courses\/Algoritmos(\?escrever)?$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Algoritmos' })).toBeVisible()
  })
})

export type { Locator }
