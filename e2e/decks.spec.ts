import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Flashcards in the built app: a category path and a pack made from the screens, a text card and
// an image card (synthetic PNG and GIF bytes), a session by keyboard (turn over, Acertei, Errei,
// the missed card back once), the next day's "Revisar" with only the cards due, the image on the
// Revisão screen, and a move to another category that keeps the progress. The timer runs out and
// turns the card over without answering; under reduced motion the card cross-fades instead of
// turning. No request leaves the app's address.

const greeting = /^Bo(m dia|a tarde|a noite)\./

/** A 1×1 PNG and a 1×1 GIF. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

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

async function goToFlashcards(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Flashcards' })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: 'Flashcards' })).toBeVisible()
}

function study(page: Page): Locator {
  return page.getByRole('region', { name: /^Sessão de (estudo|revisão do pacote)$/ })
}

/** The side of the card that shows now (the other is hidden from everyone). */
function shown(page: Page): Locator {
  return study(page).locator('.dk-face:not([aria-hidden="true"])')
}

/** A pack written straight into the vault, with plain text cards. */
async function writePack(page: Page, dir: string, title: string, cards: [string, string][]) {
  const blocks = cards
    .map(
      ([front, back], index) =>
        `\`\`\`card\nid: c-${String(index)}\nfront: ${JSON.stringify(front)}\nback: ${JSON.stringify(back)}\n\`\`\`\n`,
    )
    .join('\n')
  await writeVaultFile(
    page,
    `${dir}/deck.md`,
    `---\ntype: deck\nid: d-${title.length.toString()}\ntitle: ${JSON.stringify(title)}\ncolor: teal\n---\n${blocks}`,
  )
}

/**
 * The vault's files by path in NFC: a browser's storage may hand names back decomposed
 * ("Programação" as "c" plus a combining cedilla), which would not match the path as written.
 */
async function filesByPath(page: Page): Promise<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(await vaultFiles(page)).map(([path, text]) => [path.normalize('NFC'), text]),
  )
}

test.describe('flashcards', () => {
  test('packs made by category, cards with images, a session by keyboard, review the next day, a move', async ({
    app,
  }) => {
    test.setTimeout(150_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await goToFlashcards(page)
    await expect(page.getByText(/Nenhum pacote ainda\./)).toBeVisible()

    // A category, then a pack two levels down typed as a path.
    await page.getByRole('button', { name: 'Mais ações de Flashcards' }).click()
    await page.getByRole('menuitem', { name: 'Nova categoria' }).click()
    const categoryDialog = page.getByRole('dialog', { name: 'Nova categoria' })
    await categoryDialog.getByRole('textbox', { name: 'Nome da categoria' }).fill('Programação')
    await categoryDialog.getByRole('button', { name: 'Criar categoria' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Programação' })).toBeVisible()

    await page.getByRole('button', { name: 'Novo pacote' }).first().click()
    const deckDialog = page.getByRole('dialog', { name: 'Novo pacote de flashcards' })
    await expect(deckDialog.getByRole('combobox', { name: 'Categoria' })).toHaveValue('Programação')
    await deckDialog.getByRole('combobox', { name: 'Categoria' }).fill('Programação / Python')
    await deckDialog.getByRole('textbox', { name: 'Título' }).fill('Flashcards de Python')
    await deckDialog.getByRole('button', { name: 'Criar pacote' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Flashcards de Python' }),
    ).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Categorias' })).toContainText('Programação')

    // A text card, then a card with an image on each side.
    await page.getByRole('button', { name: 'Adicionar o primeiro cartão' }).click()
    const editor = page.getByRole('dialog', { name: 'Novo cartão' })
    await editor.getByRole('textbox', { name: 'Texto da frente' }).fill('Quanto é 2 + 2?')
    await editor.getByRole('textbox', { name: 'Texto do verso' }).fill('Quatro')
    await editor.getByRole('button', { name: 'Salvar e adicionar outro' }).click()
    await expect(editor.getByRole('textbox', { name: 'Texto da frente' })).toHaveValue('')
    await editor.getByRole('textbox', { name: 'Texto da frente' }).fill('Que figura é esta?')
    const pickers = editor.locator('input[type="file"]')
    await pickers.nth(0).setInputFiles({ name: 'ponto.png', mimeType: 'image/png', buffer: PNG })
    await expect(
      editor
        .getByRole('group', { name: 'Frente' })
        .getByRole('img', { name: 'Imagem da frente do cartão' }),
    ).toBeVisible()
    await pickers.nth(1).setInputFiles({ name: 'giro.gif', mimeType: 'image/gif', buffer: GIF })
    await expect(
      editor
        .getByRole('group', { name: 'Verso' })
        .getByRole('img', { name: 'Imagem do verso do cartão' }),
    ).toBeVisible()
    await editor.getByRole('textbox', { name: 'Texto do verso' }).fill('Um ponto')
    await editor.getByRole('button', { name: 'Adicionar cartão' }).click()
    await expect(editor).toBeHidden()
    await expect(page.locator('.dk-mini')).toHaveCount(2)

    const deckPath = 'flashcards/Programação/Python/Flashcards de Python'
    await expect
      .poll(async () => (await filesByPath(page))[`${deckPath}/deck.md`] ?? '')
      .toContain('front_image: media/ponto.png')
    const files = await filesByPath(page)
    expect(files[`${deckPath}/deck.md`]).toContain('back_image: media/giro.gif')
    expect(Object.keys(files)).toContain(`${deckPath}/media/giro.gif`)

    // Study by keyboard: Space turns over, 2 is Acertei, 1 is Errei; the miss comes back once.
    await page.getByRole('button', { name: 'Estudar', exact: true }).click()
    await expect(study(page)).toBeVisible()
    await expect(shown(page)).toContainText('Quanto é 2 + 2?')
    await page.keyboard.press(' ')
    await expect(shown(page)).toContainText('Quatro')
    await page.keyboard.press('2')
    await expect(shown(page)).toContainText('Que figura é esta?')
    await expect(shown(page).getByRole('img', { name: 'Que figura é esta?' })).toBeVisible()
    await page.keyboard.press(' ')
    await expect(shown(page)).toContainText('Um ponto')
    await page.keyboard.press('1')
    await expect(study(page).locator('.dk-study-count')).toHaveText('Cartão 3 de 3')
    await expect(shown(page)).toContainText('Que figura é esta?')
    await expect(study(page).getByText('De novo')).toBeVisible()
    await page.keyboard.press(' ')
    await page.keyboard.press('2')
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão concluída' })).toBeVisible()
    const summary = page.locator('.dk-summary-list')
    await expect(summary).toContainText('Acertei de primeira1')
    await expect(summary).toContainText('Errei1')
    await expect(page.getByRole('button', { name: 'Revisar os que errei (1)' })).toBeVisible()
    await page.getByRole('button', { name: 'Voltar ao pacote' }).click()

    // A third card, never studied: "Revisar" leaves it out.
    await page.getByRole('button', { name: 'Adicionar cartão' }).click()
    const third = page.getByRole('dialog', { name: 'Novo cartão' })
    await third.getByRole('textbox', { name: 'Texto da frente' }).fill('Cartão ainda novo')
    await third.getByRole('textbox', { name: 'Texto do verso' }).fill('Novo')
    await third.getByRole('button', { name: 'Adicionar cartão' }).click()
    await expect(page.locator('.dk-mini')).toHaveCount(3)

    // The next day: the card missed is due; the one right at once and the new one are not.
    await page.clock.setFixedTime(new Date(Date.now() + 26 * 3_600_000))
    await page.reload()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Flashcards de Python' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Revisar (1)' })).toBeEnabled()
    await page.getByRole('button', { name: 'Revisar (1)' }).click()
    await expect(page.getByRole('region', { name: 'Sessão de revisão do pacote' })).toBeVisible()
    await expect(study(page).locator('.dk-study-count')).toHaveText('Cartão 1 de 1')
    await expect(shown(page)).toContainText('Que figura é esta?')
    // Nothing answered yet: Escape leaves without asking.
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Revisar (1)' })).toBeVisible()

    // Revisão shows the card's image too.
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Revisão' })
      .click()
    await page.getByRole('button', { name: 'Começar revisão' }).click()
    const review = page.getByRole('region', { name: 'Sessão de revisão' })
    for (let turn = 0; turn < 3; turn++) {
      const front = (await review.locator('.rev-front').textContent()) ?? ''
      if (front.includes('Que figura')) break
      await page.keyboard.press(' ')
      await page.keyboard.press('3')
      await expect(review.locator('.rev-front')).not.toHaveText(front)
    }
    await expect(review.locator('.rev-front')).toHaveText('Que figura é esta?')
    await expect(review.getByRole('img', { name: 'Que figura é esta?' })).toBeVisible()
    await page.keyboard.press(' ')
    await expect(review.getByRole('img', { name: 'Um ponto' })).toBeVisible()
    await page.keyboard.press('Escape')

    // Moving the pack to another category keeps its cards' progress.
    await goToFlashcards(page)
    await page.getByRole('link', { name: /^Flashcards de Python/ }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Flashcards de Python' }),
    ).toBeVisible()
    const dueBefore = await page.locator('.dk-stats [data-tone="due"] dd').textContent()
    await page.getByRole('button', { name: 'Mais ações do pacote' }).click()
    await page.getByRole('menuitem', { name: 'Mover para outra categoria…' }).click()
    const move = page.getByRole('dialog', { name: 'Mover pacote' })
    await move.getByRole('combobox', { name: 'Para a categoria' }).fill('Linguagens / Python')
    await move.getByRole('button', { name: 'Mover pacote' }).click()
    await expect(page.getByRole('navigation', { name: 'Categorias' })).toContainText('Linguagens')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Flashcards de Python' }),
    ).toBeVisible()
    await expect(page.locator('.dk-stats [data-tone="due"] dd')).toHaveText(dueBefore ?? '')
    await expect(page.locator('.dk-mini')).toHaveCount(3)
    expect(Object.keys(await filesByPath(page))).toContain(
      'flashcards/Linguagens/Python/Flashcards de Python/media/ponto.png',
    )

    expect(outside).toEqual([])
  })

  test('the timer turns the card over when it runs out and waits for the answer', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await createVault(app)
    await writePack(page, 'flashcards/Testes/Relógio', 'Relógio', [['Uma pergunta', 'Resposta']])
    await page.reload()
    await goToFlashcards(page)
    await page.getByRole('link', { name: /^Relógio/ }).click()
    await page.getByRole('radio', { name: '10 s' }).click()
    await page.getByRole('button', { name: 'Estudar', exact: true }).click()
    const timer = study(page).getByRole('timer')
    await expect(timer).toBeVisible()

    // P pauses and resumes; the seconds do not move while paused.
    await page.keyboard.press('p')
    await expect(study(page).locator('.dk-study-note', { hasText: 'Timer pausado' })).toBeVisible()
    const paused = await timer.locator('.dk-ring-digits').textContent()
    await page.waitForTimeout(1500)
    await expect(timer.locator('.dk-ring-digits')).toHaveText(paused ?? '')
    await page.keyboard.press('p')
    await expect(study(page).locator('.dk-study-note', { hasText: 'Timer pausado' })).toBeHidden()

    await expect(study(page).getByText('Tempo esgotado. Você lembrou?')).toBeVisible({
      timeout: 15_000,
    })
    await expect(shown(page)).toContainText('Resposta')
    // Turned over, not answered: the same card, waiting for Errei or Acertei.
    await page.waitForTimeout(1000)
    await expect(study(page).locator('.dk-study-count')).toHaveText('Cartão 1 de 1')
    await expect(study(page).getByRole('button', { name: /Errei/ })).toBeVisible()
    await expect(study(page).getByRole('button', { name: /Acertei/ })).toBeVisible()
    expect(Object.keys(await vaultFiles(page)).some((path) => path.includes('/log/'))).toBe(false)
    await page.keyboard.press('2')
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão concluída' })).toBeVisible()
  })

  test('under reduced motion the card cross-fades instead of turning, and packs open at once', async ({
    app,
  }) => {
    const { page } = app
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await createVault(app)
    await writePack(page, 'flashcards/Calmo', 'Calmo', [['Frente calma', 'Verso calmo']])
    await page.reload()
    await goToFlashcards(page)
    await page.getByRole('link', { name: /^Calmo/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Calmo' })).toBeVisible()
    await page.getByRole('button', { name: 'Estudar', exact: true }).click()
    await expect(shown(page)).toContainText('Frente calma')
    await page.keyboard.press(' ')
    await expect(shown(page)).toContainText('Verso calmo')
    const flip = study(page).locator('.dk-flip-study')
    await expect
      .poll(() =>
        flip.evaluate((element) => {
          const inner = element.querySelector('.dk-flip-inner')
          const [front, back] = Array.from(element.querySelectorAll('.dk-face'))
          if (inner === null || front === undefined || back === undefined) return null
          return {
            inner: getComputedStyle(inner).transform,
            back: getComputedStyle(back).transform,
            frontOpacity: getComputedStyle(front).opacity,
          }
        }),
      )
      .toEqual({ inner: 'none', back: 'none', frontOpacity: '0' })
    await expect(shown(page)).toHaveCSS('opacity', '1')
  })
})
