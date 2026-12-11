import type { Page } from '@playwright/test'
import {
  expect,
  openVaultId,
  readDeviceValue,
  test,
  vaultFiles,
  writeVaultFile,
  type AppFixture,
} from './app/fixtures'

// The note editor in the built app, on real browser storage. Each test gets an origin of its own
// (see e2e/app/fixtures.ts).

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function press(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

function noteHash(path: string): string {
  return `#/notes/${path.split('/').map(encodeURIComponent).join('/')}`
}

async function openNote(page: Page, path: string): Promise<void> {
  await page.evaluate((hash) => {
    location.hash = hash
  }, noteHash(path))
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '')
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(editor(page)).toBeVisible()
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

/**
 * Every vault file, read straight from the browser's storage. A save running meanwhile can
 * remove a temporary file under the walk (Chromium's swap files, NotFoundError) or replace a
 * file between getFile() and reading it (NotReadableError); the walk is then retried.
 */
async function filesNow(page: Page): Promise<Record<string, string>> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await vaultFiles(page)
    } catch (error) {
      if (attempt >= 5 || !/NotFoundError|NotReadableError/.test(String(error))) throw error
      await page.waitForTimeout(100)
    }
  }
}

/** The text of a vault file, read from the browser's storage. */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  // WebKit on macOS reports stored names in NFD; vault paths are NFC.
  const files = Object.entries(await filesNow(page))
  const entry = files.find(([name]) => name.normalize('NFC') === path)?.[1]
  return entry?.slice(entry.indexOf(' ') + 1)
}

async function waitForFile(
  page: Page,
  path: string,
  check: (text: string) => boolean,
  timeout = 5000,
) {
  await expect
    .poll(
      async () => {
        const text = await fileText(page, path)
        return text !== undefined && check(text)
      },
      { timeout },
    )
    .toBe(true)
}

/**
 * Places the cursor at the end of the paragraph holding `text`. The click goes through the locator,
 * which places it when it lands and checks the paragraph is still under the pointer: what is above
 * can move just before (a card block shows its drawing for a frame or two while it is typed in).
 */
async function caretAfter(page: Page, text: string): Promise<void> {
  const paragraph = editor(page).locator('p', { hasText: text }).last()
  const box = await paragraph.boundingBox()
  if (box === null) throw new Error(`no paragraph with ${text}`)
  await paragraph.click({ position: { x: box.width - 1, y: box.height - 4 } })
}

test.describe('writing a note', () => {
  test('creates a note, types, and finds the text after a reload', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await app.page.getByRole('link', { name: 'Notas' }).click()
    await expect(app.page.getByText('Nenhuma nota ainda.')).toBeVisible()

    await app.page.getByRole('button', { name: 'Nova nota' }).click()
    await expect(app.page.getByRole('heading', { level: 1, name: 'Sem título' })).toBeVisible()
    await expect(editor(app.page)).toBeFocused()
    await app.page.keyboard.type('Primeira linha da nota sobre árvores AVL.')

    await waitForFile(app.page, 'notes/Sem título.md', (text) =>
      text.endsWith('---\nPrimeira linha da nota sobre árvores AVL.\n'),
    )
    await expect(app.page.locator('.note-status')).toContainText('Salvo')
    await app.page.reload()
    await expect(editor(app.page)).toContainText('Primeira linha da nota sobre árvores AVL.')
    await expect(app.page.getByRole('tab', { name: /Sem título/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  test('opening and closing a hand-written note writes nothing (restriction 11)', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    const handWritten = [
      '---',
      'tags: [manual]',
      '---',
      'Árvores',
      '=======',
      '',
      'Um texto com _ênfase em sublinhado_ e um [link por referência][avl].',
      '',
      '* item com asterisco',
      '* outro item',
      '',
      '[avl]: https://example.invalid/avl',
      '',
    ].join('\r\n')
    await writeVaultFile(app.page, 'notes/Escrita à mão.md', handWritten)
    await app.page.reload()
    await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    const before = await filesNow(app.page)

    await openNote(app.page, 'notes/Escrita à mão.md')
    await expect(editor(app.page)).toContainText('ênfase em sublinhado')
    await editor(app.page).click()
    await app.page.keyboard.press('ArrowDown')
    await app.page.keyboard.press('Shift+ArrowRight')
    await app.page.keyboard.press('Shift+ArrowRight')
    await app.page.locator('.notes-pane').evaluate((pane) => {
      pane.scrollTop = 200
    })
    await app.page.waitForTimeout(1200)
    // The close button is for the pointer (hidden from assistive technology): found by its title.
    await app.page.getByTitle('Fechar Escrita à mão').click()
    await expect(app.page.getByRole('tab')).toHaveCount(0)
    await app.page.getByRole('link', { name: 'Início' }).click()
    await app.page.waitForTimeout(800)

    expect(await filesNow(app.page)).toEqual(before)
    expect(await fileText(app.page, 'notes/Escrita à mão.md')).toBe(handWritten)
  })
})

test.describe('two tabs editing the same note (G2)', () => {
  async function conflictBetweenTabs(app: AppFixture) {
    await app.open()
    await createVault(app.page)
    const path = 'notes/Compartilhada.md'
    await writeVaultFile(app.page, path, 'Começo comum.\n')
    await app.page.reload()
    await openNote(app.page, path)
    const other = await app.newTab()
    await openNote(other, path)

    // Both tabs hold unsaved text when the first save lands; the other one must stop at a
    // conflict, whichever saves first. Each text goes in as one input: typed key by key on a
    // loaded machine, the other tab's automatic save could land halfway through this tab's typing.
    await caretAfter(other, 'Começo comum.')
    await other.keyboard.insertText(' Texto da aba B.')
    await caretAfter(app.page, 'Começo comum.')
    await app.page.keyboard.insertText(' Texto da aba A.')
    await press(app.page, 'Mod+s')

    const conflictHeading = 'Esta nota mudou em outro lugar enquanto você editava'
    await expect
      .poll(async () => {
        const a = await app.page.getByText(conflictHeading).count()
        const b = await other.getByText(conflictHeading).count()
        return a + b
      })
      .toBe(1)
    const aLost = (await app.page.getByText(conflictHeading).count()) === 1
    const conflicted = aLost ? app.page : other
    const winner = aLost ? other : app.page
    const mine = aLost ? 'Texto da aba A.' : 'Texto da aba B.'
    const theirs = aLost ? 'Texto da aba B.' : 'Texto da aba A.'

    // Nothing is lost: the file has the winner's text, the conflicted tab shows both on demand.
    await waitForFile(app.page, path, (text) => text.includes(theirs))
    expect(await fileText(app.page, path)).not.toContain(mine)
    await expect(editor(conflicted)).toContainText(mine)
    await conflicted.getByRole('button', { name: 'Comparar versões' }).click()
    await expect(conflicted.getByRole('region', { name: 'Sua versão' })).toContainText(mine)
    await expect(conflicted.getByRole('region', { name: 'Versão no disco' })).toContainText(theirs)
    await conflicted.waitForTimeout(1000)
    expect(await fileText(app.page, path)).not.toContain(mine)
    return { path, conflicted, winner, mine, theirs }
  }

  test('keep mine writes my version over the other', async ({ app }) => {
    const { path, conflicted, winner, mine, theirs } = await conflictBetweenTabs(app)

    await conflicted.getByRole('button', { name: 'Manter a minha' }).click()

    await waitForFile(app.page, path, (text) => text.includes(mine) && !text.includes(theirs))
    await expect(conflicted.locator('.note-status')).toContainText('Salvo')
    await expect(editor(winner)).toContainText(mine)
  })

  test('take theirs shows the other version and writes nothing', async ({ app }) => {
    const { path, conflicted, mine, theirs } = await conflictBetweenTabs(app)
    const before = await filesNow(app.page)

    await conflicted.getByRole('button', { name: 'Ficar com a outra' }).click()
    // It drops unsaved text: asked first.
    await conflicted
      .getByRole('alertdialog', { name: 'Ficar com a versão do disco?' })
      .getByRole('button', { name: 'Ficar com a outra' })
      .click()

    await expect(editor(conflicted)).toContainText(theirs)
    await expect(editor(conflicted)).not.toContainText(mine)
    await conflicted.waitForTimeout(800)
    expect(await filesNow(app.page)).toEqual(before)
    expect(await fileText(app.page, path)).toContain(theirs)
  })

  test('keep both saves my version as a copy and opens it', async ({ app }) => {
    const { path, conflicted, mine, theirs } = await conflictBetweenTabs(app)

    await conflicted.getByRole('button', { name: 'Manter as duas' }).click()

    await expect(
      conflicted.getByRole('heading', {
        level: 1,
        name: /^Compartilhada \(conflito \d{4}-\d{2}-\d{2} \d{4}\)$/,
      }),
    ).toBeVisible()
    await expect(editor(conflicted)).toContainText(mine)
    const files = await filesNow(app.page)
    const copy = Object.keys(files).find((name) => name.startsWith('notes/Compartilhada (conflito'))
    expect(copy).toBeDefined()
    expect(await fileText(app.page, copy ?? '')).toContain(mine)
    expect(await fileText(app.page, path)).toContain(theirs)
    expect(await fileText(app.page, path)).not.toContain(mine)
  })
})

test.describe('two tabs typing key by key in the same note (G2)', () => {
  test('every key typed in each tab is in the version that tab keeps', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    const path = 'notes/Compartilhada.md'
    await writeVaultFile(app.page, path, 'Começo comum.\n')
    await app.page.reload()
    await openNote(app.page, path)
    const other = await app.newTab()
    await openNote(other, path)
    await caretAfter(app.page, 'Começo comum.')
    await caretAfter(other, 'Começo comum.')

    // Tab A types without a pause long enough to save; tab B types, saves, and types again,
    // so the conflict lands in the middle of A's typing (or, on a stalled machine, of B's).
    const typedA = ' Aba A digita tecla a tecla, antes, durante e depois do conflito: fim A.'
    const typedB = [' Aba B primeiro,', ' e B depois do salvamento: fim B.']
    const typingA = app.page.keyboard.type(typedA, { delay: 50 })
    await app.page.waitForTimeout(200)
    await other.keyboard.type(typedB[0] ?? '', { delay: 50 })
    await waitForFile(other, path, (text) => text.includes(typedB[0] ?? ''))
    await other.keyboard.type(typedB[1] ?? '', { delay: 50 })
    await typingA

    const conflictHeading = 'Esta nota mudou em outro lugar enquanto você editava'
    await expect
      .poll(async () => {
        const a = await app.page.getByText(conflictHeading).count()
        const b = await other.getByText(conflictHeading).count()
        return a + b
      })
      .toBe(1)
    const aConflicted = (await app.page.getByText(conflictHeading).count()) === 1
    const conflicted = aConflicted ? app.page : other
    const mine = aConflicted ? typedA : typedB.join('')
    const theirs = aConflicted ? typedB.join('') : typedA

    // The conflicted tab kept every key, and the editor kept the focus.
    await expect(editor(conflicted)).toContainText(mine)
    await expect(editor(conflicted)).toBeFocused()
    await waitForFile(app.page, path, (text) => text.includes(theirs))
    expect(await fileText(app.page, path)).not.toContain(mine)

    await conflicted.getByRole('button', { name: 'Manter as duas' }).click()

    await expect(
      conflicted.getByRole('heading', {
        level: 1,
        name: /^Compartilhada \(conflito \d{4}-\d{2}-\d{2} \d{4}\)$/,
      }),
    ).toBeVisible()
    const files = await filesNow(app.page)
    const copy = Object.keys(files).find((name) => name.startsWith('notes/Compartilhada (conflito'))
    expect(copy).toBeDefined()
    expect(await fileText(app.page, copy ?? '')).toContain(`Começo comum.${mine}\n`)
    expect(await fileText(app.page, path)).toContain(`Começo comum.${theirs}\n`)
    expect(await fileText(app.page, path)).not.toContain(mine)
  })
})

test.describe('closing with an edit pending (G5)', () => {
  const ending = ' e o fim da frase digitado antes de fechar.'

  async function noteWithPendingEdit(app: AppFixture) {
    await app.open()
    await createVault(app.page)
    const path = 'notes/Pendente.md'
    await writeVaultFile(app.page, path, 'Começo da frase.\n')
    await app.page.reload()
    await openNote(app.page, path)
    await caretAfter(app.page, 'Começo da frase.')
    await app.page.keyboard.type(ending)
    return path
  }

  test('typing and closing the tab at once keeps the end of the text', async ({ app }) => {
    const path = await noteWithPendingEdit(app)
    // Another page keeps the browser profile open, as other tabs would.
    const keeper = await app.context.newPage()
    await keeper.goto(`${app.server.origin}/blank`)
    await app.page.close()

    const next = await app.newTab()
    await expect(next.getByRole('heading', { level: 1 })).toBeVisible()
    await waitForFile(next, path, (text) => text === `Começo da frase.${ending}\n`, 15_000)
    await openNote(next, path)
    await expect(editor(next)).toContainText(`Começo da frase.${ending}`)
  })

  test('typing and reloading at once keeps the end of the text', async ({ app }) => {
    const path = await noteWithPendingEdit(app)
    await app.page.reload()

    await waitForFile(app.page, path, (text) => text === `Começo da frase.${ending}\n`, 15_000)
    await expect(editor(app.page)).toContainText(`Começo da frase.${ending}`)
  })

  test('typing and leaving the app at once keeps the end of the text', async ({ app }) => {
    const path = await noteWithPendingEdit(app)
    await app.page.goto(`${app.server.origin}/blank`)
    await app.page.goto(app.server.url)

    await waitForFile(app.page, path, (text) => text === `Começo da frase.${ending}\n`, 15_000)
  })
})

test.describe('links and images', () => {
  test('[[ suggests notes, inserts the link, and the link opens its note', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await writeVaultFile(app.page, 'notes/estruturas/Grafos.md', 'Vértices e arestas.\n')
    await writeVaultFile(app.page, 'notes/Origem.md', 'Ver também:\n')
    await app.page.reload()
    await openNote(app.page, 'notes/Origem.md')

    await caretAfter(app.page, 'Ver também:')
    await app.page.keyboard.type(' [[graf')
    const list = app.page.getByRole('listbox', { name: 'Notas para o link' })
    await expect(list.getByRole('option', { name: /Grafos/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(editor(app.page)).toHaveAttribute('aria-activedescendant', /option-0$/)
    await app.page.keyboard.press('Enter')
    await expect(list).toBeHidden()

    await waitForFile(app.page, 'notes/Origem.md', (text) => text === 'Ver também: [[Grafos]]\n')
    await editor(app.page).getByRole('link', { name: 'Grafos' }).click()
    await expect(app.page.getByRole('heading', { level: 1, name: 'Grafos' })).toBeVisible()
    await expect(editor(app.page)).toContainText('Vértices e arestas.')
  })

  test('a link to a note that does not exist creates it when clicked', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await writeVaultFile(app.page, 'notes/Origem.md', 'Próximo passo:\n')
    await app.page.reload()
    await openNote(app.page, 'notes/Origem.md')

    await caretAfter(app.page, 'Próximo passo:')
    await app.page.keyboard.type(' [[Heaps binários]]')
    const link = editor(app.page).getByRole('link', { name: /Heaps binários/ })
    await expect(link).toHaveAttribute('data-state', 'unresolved')
    await waitForFile(app.page, 'notes/Origem.md', (text) => text.includes('[[Heaps binários]]'))

    await link.click()
    await expect(app.page.getByRole('heading', { level: 1, name: 'Heaps binários' })).toBeVisible()
    await waitForFile(app.page, 'notes/Heaps binários.md', (text) => text.startsWith('---\nid: '))
    await app.page.getByRole('tab', { name: /Origem/ }).click()
    await expect(editor(app.page).getByRole('link', { name: 'Heaps binários' })).toHaveAttribute(
      'data-state',
      'resolved',
    )
  })

  test('pasting an image stores it in attachments and links it with ![[...]]', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await writeVaultFile(app.page, 'notes/Com imagem.md', 'Diagrama:\n')
    await app.page.reload()
    await openNote(app.page, 'notes/Com imagem.md')
    await caretAfter(app.page, 'Diagrama:')

    await editor(app.page).evaluate(async (element) => {
      const canvas = document.createElement('canvas')
      canvas.width = 8
      canvas.height = 8
      const context = canvas.getContext('2d')
      if (context) {
        context.fillStyle = '#1b6e66'
        context.fillRect(0, 0, 8, 8)
      }
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/png')
      })
      if (blob === null) throw new Error('no image')
      const data = new DataTransfer()
      data.items.add(new File([blob], 'diagrama de camadas.png', { type: 'image/png' }))
      const paste = new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      })
      if (paste.clipboardData?.files.length === 1) {
        element.dispatchEvent(paste)
        return
      }
      // A scripted paste carries no files in this browser (Firefox); dropping the same file
      // goes through the same storing code.
      const paragraph = element.querySelector('p')?.getBoundingClientRect()
      element.dispatchEvent(
        new DragEvent('drop', {
          dataTransfer: data,
          clientX: (paragraph?.right ?? 0) - 2,
          clientY: (paragraph?.bottom ?? 0) - 4,
          bubbles: true,
          cancelable: true,
        }),
      )
    })

    await waitForFile(app.page, 'notes/Com imagem.md', (text) =>
      text.includes('![[diagrama de camadas.png]]'),
    )
    const files = await filesNow(app.page)
    expect(Object.keys(files)).toContain('attachments/diagrama de camadas.png')
    await expect(editor(app.page).locator('.note-embed img')).toBeVisible()
  })
})

test.describe('tabs', () => {
  test('are reordered with the pointer and come back in that order after a reload', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    for (const name of ['Primeira', 'Segunda', 'Terceira']) {
      await writeVaultFile(app.page, `notes/${name}.md`, `${name}.\n`)
    }
    await app.page.reload()
    for (const name of ['Primeira', 'Segunda', 'Terceira'])
      await openNote(app.page, `notes/${name}.md`)
    const tabs = app.page.getByRole('tab')
    await expect(tabs).toHaveText(['Primeira', 'Segunda', 'Terceira'])

    await app.page
      .locator('.note-tab', { hasText: 'Terceira' })
      .dragTo(app.page.locator('.note-tab', { hasText: 'Primeira' }), {
        targetPosition: { x: 6, y: 10 },
      })

    await expect(tabs).toHaveText(['Terceira', 'Primeira', 'Segunda'])
    // The device has it: it is written right after the drop, and a reload a few milliseconds
    // later, faster than any hand, would come before it.
    const kept = `note-tabs:${await openVaultId(app.page)}`
    await expect
      .poll(async () => {
        const stored = (await readDeviceValue(app.page, kept)) as
          { groups?: Record<string, { tabs?: string[] }> } | undefined
        return Object.values(stored?.groups ?? {}).map((group) => group.tabs)
      })
      .toEqual([['notes/Terceira.md', 'notes/Primeira.md', 'notes/Segunda.md']])
    await app.page.reload()
    await expect(app.page.getByRole('tab')).toHaveText(['Terceira', 'Primeira', 'Segunda'])
    await expect(app.page.getByRole('tab', { name: 'Terceira' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })
})

test.describe('the keyboard alone', () => {
  test('creates a note, inserts blocks and links, and reaches the formatting bar', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    await writeVaultFile(app.page, 'notes/Grafos.md', 'Vértices.\n')
    await app.page.reload()
    await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    await press(app.page, 'Mod+k')
    await app.page.keyboard.type('nova nota')
    await app.page.keyboard.press('Enter')
    await expect(editor(app.page)).toBeFocused()

    await app.page.keyboard.type('/tit')
    const blocks = app.page.getByRole('listbox', { name: 'Inserir bloco' })
    await expect(blocks).toBeVisible()
    await expect(blocks.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')
    await app.page.keyboard.press('ArrowDown')
    await expect(blocks.getByRole('option', { name: /Título 2/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await app.page.keyboard.press('Enter')
    await app.page.keyboard.type('Revisão')
    await app.page.keyboard.press('Enter')
    await app.page.keyboard.type('Ver [[graf')
    await expect(app.page.getByRole('listbox', { name: 'Notas para o link' })).toBeVisible()
    await app.page.keyboard.press('Enter')
    await app.page.keyboard.type(' hoje')

    await waitForFile(app.page, 'notes/Sem título.md', (text) =>
      text.endsWith('---\n## Revisão\n\nVer [[Grafos]] hoje\n'),
    )

    await app.page.keyboard.press('Shift+ArrowLeft')
    await app.page.keyboard.press('Shift+ArrowLeft')
    await app.page.keyboard.press('Alt+F10')
    const bar = app.page.getByRole('toolbar', { name: 'Formatação' })
    await expect(bar.getByRole('button', { name: 'Negrito' })).toBeFocused()
    await app.page.keyboard.press('ArrowRight')
    await expect(bar.getByRole('button', { name: 'Itálico' })).toBeFocused()
    await app.page.keyboard.press('Enter')
    await waitForFile(app.page, 'notes/Sem título.md', (text) =>
      text.endsWith('Ver [[Grafos]] ho*je*\n'),
    )
    await app.page.keyboard.press('Escape')
    await expect(editor(app.page)).toBeFocused()

    // Tabs from the palette: previous, next, close.
    await openNote(app.page, 'notes/Grafos.md')
    const command = async (name: string) => {
      await press(app.page, 'Mod+k')
      await app.page.keyboard.type(name)
      await app.page.keyboard.press('Enter')
    }
    await command('aba anterior')
    await expect(app.page.getByRole('heading', { level: 1, name: 'Sem título' })).toBeVisible()
    await command('próxima aba')
    await expect(app.page.getByRole('heading', { level: 1, name: 'Grafos' })).toBeVisible()

    // Tabs: arrows move between them, Alt+Shift+arrows move one, Delete closes one.
    await app.page.getByRole('tab', { name: /Grafos/ }).focus()
    await app.page.keyboard.press('ArrowLeft')
    await expect(app.page.getByRole('tab', { name: /Sem título/ })).toBeFocused()
    await app.page.keyboard.press('Alt+Shift+ArrowRight')
    await expect(app.page.getByRole('tab').first()).toHaveAccessibleName(/Grafos/)
    await expect(app.page.getByRole('tab', { name: /Sem título/ })).toBeFocused()
    await app.page.keyboard.press('Delete')
    await expect(app.page.getByRole('tab')).toHaveCount(1)
    await command('fechar aba')
    await expect(app.page.getByRole('tab')).toHaveCount(0)
    await expect(app.page.getByRole('heading', { level: 1, name: 'Notas' })).toBeVisible()
  })
})
