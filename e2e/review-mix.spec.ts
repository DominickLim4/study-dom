import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// "Misturar assuntos" in Revisão: off by default, kept on this device across a reload; on, the new
// cards of two notes come one note after the other, and a quiz of a lesson already done comes in
// as loose practice: answering it records the quiz's `activity` event, never a `review`. No request
// leaves the app's address.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DEVICE = 'web-aaaaaaaaaaaa'

function outsideRequests(app: AppFixture): string[] {
  const outside: string[] = []
  app.context.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('data:') || url.startsWith('blob:')) return
    if (new URL(url).origin !== app.server.origin) outside.push(url)
  })
  return outside
}

const card = (id: string, front: string) =>
  `\`\`\`card\nid: ${id}\nfront: "${front}"\nback: Verso\n\`\`\`\n\n`

async function writeContent(page: Page): Promise<void> {
  await writeVaultFile(page, 'notes/A.md', `# A\n\n${card('a-1', 'A um')}${card('a-2', 'A dois')}`)
  await writeVaultFile(page, 'notes/B.md', `# B\n\n${card('b-1', 'B um')}${card('b-2', 'B dois')}`)
  await writeVaultFile(
    page,
    'courses/grafos/course.md',
    '---\ntype: course\nid: c-grafos\ntitle: "Grafos"\n---\n- [[00-intro|Introdução]]\n',
  )
  await writeVaultFile(
    page,
    'courses/grafos/00-intro.md',
    [
      '---',
      'type: lesson',
      'id: l-00',
      'course: c-grafos',
      'title: "Introdução"',
      '---',
      'Um grafo tem vértices e arestas.',
      '',
      '```quiz',
      'id: q-intro',
      'question: Do que um grafo é feito?',
      'options: ["Só de vértices", "Vértices e arestas"]',
      'answer: 1',
      '```',
      '',
    ].join('\n'),
  )
  const at = new Date(Date.now() - 86_400_000).toISOString()
  const done = {
    v: 1,
    id: '01JC0000000000000000000000',
    at,
    device: DEVICE,
    type: 'lesson-done',
    lesson: 'l-00',
    course: 'c-grafos',
  }
  await writeVaultFile(
    page,
    `.studydom/log/${DEVICE}/${at.slice(0, 7)}.jsonl`,
    `${JSON.stringify(done)}\n`,
  )
}

/** Every event of the log files, parsed. */
async function events(page: Page): Promise<{ type: string; activity?: string; item?: string }[]> {
  const files = await vaultFiles(page)
  return Object.entries(files)
    .filter(([name]) => name.includes('.studydom/log/'))
    .flatMap(([, entry]) => entry.slice(entry.indexOf(' ') + 1).split('\n'))
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { type: string; activity?: string; item?: string })
}

const session = (page: Page): Locator => page.getByRole('region', { name: 'Sessão de revisão' })

async function goToReview(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Revisão' })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: 'Revisão' })).toBeVisible()
}

/** Shows the card's back and rates it Fácil, so it does not come back today. */
async function rateEasy(page: Page, front: string): Promise<void> {
  await expect(session(page).locator('.rev-front')).toHaveText(front)
  await page.keyboard.press('Space')
  await page.keyboard.press('4')
}

test.describe('review mixed', () => {
  test('the cards of two notes alternate, and a quiz of a lesson done comes in loose', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const outside = outsideRequests(app)
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await writeContent(page)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    // ---- off by default; on, kept on this device -------------------------------------------------
    await goToReview(page)
    const mix = page.getByRole('switch', { name: 'Misturar assuntos' })
    await expect(mix).toHaveAttribute('aria-checked', 'false')
    await mix.click()
    await expect(mix).toHaveAttribute('aria-checked', 'true')
    await page.reload()
    await expect(page.getByRole('switch', { name: 'Misturar assuntos' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    // ---- the order alternates notes; after three cards, the loose quiz --------------------------
    await page.getByRole('button', { name: 'Começar revisão' }).click()
    await rateEasy(page, 'A um')
    await rateEasy(page, 'B um')
    await rateEasy(page, 'A dois')
    const practice = session(page).locator('[data-kind="practice"]')
    await expect(practice).toContainText('Prática solta · de Introdução, Grafos')
    await practice.getByRole('radio', { name: 'Vértices e arestas' }).check()
    await practice.getByRole('button', { name: 'Verificar' }).click()
    await expect(practice).toContainText('Certo.')
    await expect
      .poll(async () => (await events(page)).filter((event) => event.type === 'activity'))
      .toEqual([expect.objectContaining({ activity: 'q-intro' })])
    await practice.getByRole('button', { name: 'Continuar' }).click()
    await rateEasy(page, 'B dois')

    // ---- the summary; only the four cards were reviewed ----------------------------------------
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeVisible()
    await expect(page.locator('.rev-summary-list')).toContainText('Prática solta')
    await expect(page.locator('.rev-summary-list')).toContainText('1 pergunta')
    await expect
      .poll(async () =>
        (await events(page))
          .filter((event) => event.type === 'review')
          .map((event) => event.item)
          .sort(),
      )
      .toEqual(['a-1', 'a-2', 'b-1', 'b-2'])

    expect(outside).toEqual([])
  })
})
