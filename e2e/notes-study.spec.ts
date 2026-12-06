import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { axeSource } from './app/axe'
import { expect, readDeviceValue, test, vaultFiles, writeVaultFile } from './app/fixtures'
import { settled } from './app/settled'

// Studying from a note, in the built app on real browser storage: a selected phrase becomes a
// review card ("Virar cartão") that the review queue picks up once saved; and "Explicar de memória"
// hides the note, keeps the draft on the device across a reload, compares, and keeps the text in
// today's daily note with the note recorded as studied.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const NOTE_ID = '01JE7Y8M0000000000000000AB'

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

async function openNote(page: Page, title: string): Promise<void> {
  await page.getByRole('link', { name: 'Notas' }).first().click()
  await page
    .getByRole('tree', { name: 'Minhas notas' })
    .getByRole('treeitem', { name: title, exact: true })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

/**
 * Selects from the start of `first` to the end of `last` (the same words when not given) in the
 * editor's text, as a drag over them would.
 */
async function selectWords(page: Page, first: string, last = first): Promise<void> {
  await editor(page).click()
  await editor(page).evaluate(
    (root, [from, to]) => {
      const find = (needle: string) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const at = node.textContent?.indexOf(needle) ?? -1
          if (at !== -1) return { node, at }
        }
        throw new Error(`no ${needle} in the note`)
      }
      const start = find(from)
      const end = find(to)
      const range = document.createRange()
      range.setStart(start.node, start.at)
      range.setEnd(end.node, end.at + to.length)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    },
    [first, last] as const,
  )
}

test.describe('studying from a note', () => {
  test('"Virar cartão" makes a card of the selected words, reviewed from the queue', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await app.open()
    await createVault(page)
    await seed(page, {
      'notes/Redes.md': `---\nid: ${NOTE_ID}\n---\nO TCP usa três passos para abrir a conexão.\n\nOutro parágrafo.\n`,
    })
    await openNote(page, 'Redes')

    // Two paragraphs selected: the action is there but refused, saying why.
    await selectWords(page, 'três', 'Outro')
    const turn = page.getByRole('toolbar', { name: 'Formatação' }).getByRole('button', {
      name: 'Virar cartão',
    })
    await expect(turn).toHaveAttribute('aria-disabled', 'true')
    await expect(turn).toHaveAccessibleDescription('Selecione palavras de um parágrafo só.')
    expect(await violations(page)).toEqual([])

    await selectWords(page, 'três')
    await expect(turn).not.toHaveAttribute('aria-disabled', 'true')
    await turn.click()
    await expect(page.locator('.app-topbar .app-announcement-line')).toContainText(
      'Cartão criado logo abaixo do parágrafo.',
    )
    await expect(page.locator('.note-status')).toContainText('Salvo')

    const saved = (await filesNow(page))['notes/Redes.md'] ?? ''
    expect(saved).toMatch(
      /^---\nid: \S+\n---\nO TCP usa três passos para abrir a conexão\.\n\n```card\nid: c-[0-9A-Z]{26}\nfront: O TCP usa ____ passos para abrir a conexão\.\nback: três\n```\n\nOutro parágrafo\.\n$/u,
    )

    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Revisão' })
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Revisão' })).toBeVisible()
    await expect(
      page.locator('.rev-counts > div').filter({ hasText: 'Novos' }).locator('dd'),
    ).toHaveText('1')
    await page.getByRole('button', { name: 'Começar revisão' }).click()
    const session = page.getByRole('region', { name: 'Sessão de revisão' })
    await expect(session.locator('.rev-front')).toHaveText(
      'O TCP usa ____ passos para abrir a conexão.',
    )
    await page.keyboard.press(' ')
    await expect(session.getByText('três', { exact: true })).toBeVisible()
  })

  test('"Explicar de memória" hides the note, keeps the draft, compares and keeps the text', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await app.open()
    await createVault(page)
    await seed(page, {
      'notes/Árvores.md': `---\nid: ${NOTE_ID}\n---\nUma árvore com n vértices tem n - 1 arestas.\n`,
    })
    await openNote(page, 'Árvores')

    await page.getByRole('button', { name: 'Mais ações: Árvores' }).click()
    await page.getByRole('menuitem', { name: 'Explicar de memória' }).click()
    const field = page.getByRole('textbox', { name: 'O que você lembra de “Árvores”' })
    await expect(field).toBeFocused()
    await expect(editor(page)).toBeHidden()
    await expect(page.getByText('n - 1 arestas')).toBeHidden()

    await page.keyboard.type('Não tem ciclos e liga todos os vértices.')
    const vaultId = (
      JSON.parse((await filesNow(page))['.studydom/vault.json'] ?? '{}') as { vaultId: string }
    ).vaultId
    await expect
      .poll(() => readDeviceValue(page, `explain-draft:${vaultId}:notes/árvores.md`))
      .toEqual({ v: 1, text: 'Não tem ciclos e liga todos os vértices.', open: true })

    // The draft is on the device: after a reload the explanation is open again, with the text.
    await page.reload()
    await expect(field).toHaveValue('Não tem ciclos e liga todos os vértices.')
    await expect(editor(page)).toBeHidden()

    await page.getByRole('button', { name: 'Comparar' }).click()
    const note = page.getByRole('region', { name: 'A nota' })
    await expect(note.getByText('Uma árvore com n vértices tem n - 1 arestas.')).toBeVisible()
    await expect(field).toHaveValue('Não tem ciclos e liga todos os vértices.')
    expect(await violations(page)).toEqual([])

    await page.getByRole('button', { name: 'Guardar na nota de hoje' }).click()
    await expect(page.locator('.app-topbar .app-announcement-line')).toContainText(
      'Explicação guardada na nota de hoje. “Árvores” marcada como estudada.',
    )
    await expect(field).toBeHidden()
    await expect(editor(page)).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Árvores' })).toBeFocused()

    const today = await page.evaluate(() => {
      const now = new Date()
      const pad = (value: number) => String(value).padStart(2, '0')
      return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    })
    const files = await filesNow(page)
    expect(files[`daily/${today}.md`]).toMatch(
      /\n## Explicado de memória: \[\[Árvores\]\]\n\nNão tem ciclos e liga todos os vértices\.\n$/u,
    )
    // The note itself is untouched.
    expect(files['notes/Árvores.md']).toBe(
      `---\nid: ${NOTE_ID}\n---\nUma árvore com n vértices tem n - 1 arestas.\n`,
    )
    await expect
      .poll(async () =>
        Object.entries(await filesNow(page))
          .filter(([path]) => path.startsWith('.studydom/log/'))
          .flatMap(([, text]) => text.split('\n'))
          .filter((line) => line.includes('"type":"studied"'))
          .map((line) => (JSON.parse(line) as { note: string }).note),
      )
      .toEqual([NOTE_ID])
    expect(await readDeviceValue(page, `explain-draft:${vaultId}:notes/árvores.md`)).toBeUndefined()
  })
})
