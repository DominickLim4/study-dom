import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Questões in the built app: two topics made from the screens, a multiple-choice question and a
// certo/errado one written by the form, a practice mixing both topics with the answer shown right
// away (one answered wrong), "Refazer as que errei", and the numbers after a reload. A lesson's
// question shows under "Dos cursos" without being copied anywhere.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const COURSE: Record<string, string> = {
  'courses/redes/course.md': [
    '---',
    'type: course',
    'id: c-redes',
    'title: "Redes"',
    '---',
    'Um curso curto.',
    '',
    '- [[01-camadas|Camadas]]',
    '',
  ].join('\n'),
  'courses/redes/01-camadas.md': [
    '---',
    'type: lesson',
    'id: l-camadas',
    'course: c-redes',
    'title: "Camadas"',
    '---',
    'O modelo OSI tem sete camadas.',
    '',
    '```quiz',
    'id: q-osi',
    'question: Quantas camadas tem o modelo OSI?',
    'options: ["5", "7"]',
    'answer: 1',
    '```',
    '',
  ].join('\n'),
}

const MC = 'Qual camada do modelo OSI roteia pacotes?'
const TF = 'O TCP garante a entrega dos segmentos.'

async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(COURSE)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

async function goToQuestions(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Questões' })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: 'Questões' })).toBeVisible()
}

async function newTopic(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Novo', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Tema de questões' }).click()
  const dialog = page.getByRole('dialog', { name: 'Novo tema' })
  await dialog.getByLabel('Nome do tema').fill(name)
  await dialog.getByRole('button', { name: 'Criar tema' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

/** A file's text from vaultFiles (which puts its modification time first). */
const textOf = (entry: string | undefined) => entry?.replace(/^\d+ /u, '')

/** The row of a topic in the bank. */
function row(page: Page, title: string): Locator {
  // The topic's own row, not the group around it.
  return page
    .locator('li.qz-row')
    .filter({ has: page.getByRole('checkbox', { name: `Escolher ${title}`, exact: true }) })
}

test.describe('questions', () => {
  test('topics and questions made from the screens, a mixed practice, the wrong ones again, the numbers', async ({
    app,
  }) => {
    const page = await createVault(app)
    await goToQuestions(page)

    // The lesson's question is there already, under its course.
    await expect(page.getByRole('heading', { level: 2, name: 'Dos cursos' })).toBeVisible()
    await expect(row(page, 'Camadas')).toContainText('1 questão')
    await expect(row(page, 'Camadas')).toContainText('0 respondidas')
    await expect(row(page, 'Camadas')).toContainText('Nenhuma respondida')

    // A topic, and a multiple-choice question in it from the topic's own menu.
    await newTopic(page, 'Roteamento')
    await page.getByRole('button', { name: 'Mais ações de Roteamento' }).click()
    await page.getByRole('menuitem', { name: 'Nova questão' }).click()
    let dialog = page.getByRole('dialog', { name: 'Nova questão' })
    await expect(dialog.getByLabel('Tema', { exact: true })).toHaveValue('questions/Roteamento.md')
    await dialog.getByLabel('Enunciado').fill(MC)
    await dialog.getByRole('textbox', { name: 'Alternativa A' }).fill('Enlace')
    await dialog.getByRole('textbox', { name: 'Alternativa B' }).fill('Rede')
    // Nothing marked right yet: the form says so beside the options.
    await dialog.getByRole('button', { name: 'Gravar questão' }).click()
    await expect(dialog.getByText('Marque ao menos uma alternativa certa.')).toBeVisible()
    await dialog.getByRole('checkbox', { name: 'Alternativa B é certa' }).check()
    await dialog.getByLabel('Explicação').fill('O roteamento é da camada de rede.')
    await dialog.getByRole('button', { name: 'Gravar questão' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('listitem').filter({ hasText: MC })).toBeVisible()

    // A second topic and a certo/errado question, from the "Novo" menu.
    await newTopic(page, 'Transporte')
    await page.getByRole('button', { name: 'Novo', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Questão', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Nova questão' })
    await expect(dialog.getByLabel('Tema', { exact: true })).toHaveValue('questions/Transporte.md')
    await dialog.getByRole('radio', { name: 'Certo ou errado' }).click()
    await dialog.getByRole('textbox', { name: 'Afirmação' }).fill(TF)
    await dialog.getByRole('radio', { name: 'Certo', exact: true }).check()
    await dialog.getByRole('button', { name: 'Gravar questão' }).click()
    await expect(dialog).toBeHidden()

    // Both written as quiz blocks the lessons would read.
    const files = await vaultFiles(page)
    expect(textOf(files['questions/Roteamento.md'])).toMatch(
      /^# Roteamento\n\n```quiz\nid: q-[^\n]+\nquestion: Qual camada[^\n]+\noptions: \[Enlace, Rede\]\nanswer: 1\nexplanation: [^\n]+\n```\n$/u,
    )
    expect(textOf(files['questions/Transporte.md'])).toContain(
      'options: [Certo, Errado]\nanswer: 0\n',
    )

    // A practice of both topics, mixed, corrected right away.
    await page.getByRole('link', { name: 'Questões' }).first().click()
    await expect(page.getByRole('heading', { level: 1, name: 'Questões' })).toBeVisible()
    await row(page, 'Roteamento').getByRole('checkbox').check()
    await row(page, 'Transporte').getByRole('checkbox').check()
    const panel = page.getByRole('complementary', { name: 'Montar a prática' })
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('2 temas escolhidos')
    await panel.getByRole('switch', { name: 'Misturar temas' }).click()
    await expect(panel.getByRole('radio', { name: 'Na hora' })).toBeChecked()
    await panel.getByRole('button', { name: 'Começar (2 questões)' }).click()

    const progress = page.getByRole('progressbar')
    for (let step = 0; step < 2; step++) {
      await expect(progress).toHaveAccessibleName(`Questão ${String(step + 1)} de 2`)
      if (await page.getByText(MC).isVisible()) {
        // Wrong on purpose: Enlace, by its letter, then Enter.
        await page.keyboard.press('a')
        await expect(page.getByRole('radio', { name: 'Enlace' })).toBeChecked()
        await page.keyboard.press('Enter')
        await expect(page.getByText('Você errou. Resposta: B.')).toBeVisible()
        await expect(page.getByText('O roteamento é da camada de rede.')).toBeVisible()
      } else {
        await expect(page.getByText(TF)).toBeVisible()
        await page.getByText('Certo', { exact: true }).click()
        await page.getByRole('button', { name: 'Responder' }).click()
        await expect(page.getByText('Você acertou.')).toBeVisible()
      }
      await page.keyboard.press('Enter')
    }

    await expect(page.getByRole('heading', { level: 1, name: 'Resultado' })).toBeVisible()
    await expect(page.getByText('Você acertou 1 de 2 questões.')).toBeAttached()
    const wrong = page.getByRole('region', { name: 'As que você errou' })
    await expect(wrong).toContainText(MC)
    await expect(wrong).toContainText('Rede')
    await expect(wrong).toContainText('Você marcou A.')

    // Again, only the one answered wrong; wrong once more.
    await page.getByRole('button', { name: 'Refazer as que errei' }).click()
    await expect(progress).toHaveAccessibleName('Questão 1 de 1')
    await expect(page.getByText(MC)).toBeVisible()
    await page.keyboard.press('1')
    await page.keyboard.press('Enter')
    await expect(page.getByText('Você errou. Resposta: B.')).toBeVisible()
    await page.getByRole('button', { name: 'Ver resultado' }).click()
    await expect(page.getByText('Você acertou 0 de 1 questão.')).toBeAttached()
    await page.getByRole('button', { name: 'Voltar às questões' }).click()

    // After a reload the numbers come from the log: the last answer decides.
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Questões' })).toBeVisible()
    await expect(row(page, 'Roteamento')).toContainText('1 questão · 1 respondida · 1 errada')
    await expect(row(page, 'Roteamento').getByText('0% de acerto')).toBeAttached()
    await expect(row(page, 'Transporte').getByText('100% de acerto')).toBeAttached()
    await expect(page.getByText('Você errou 1 questão de Roteamento.')).toBeVisible()

    // The answers are in the log, by topic, and nothing was written into the topics.
    const after = await vaultFiles(page)
    expect(after['questions/Roteamento.md']).toBe(files['questions/Roteamento.md'])
    const log = Object.entries(after)
      .filter(([path]) => path.startsWith('.studydom/log/'))
      .map(([, text]) => textOf(text))
      .join('\n')
    expect(log.match(/"topic":"questions\/Roteamento\.md"/gu)).toHaveLength(2)
  })
})
