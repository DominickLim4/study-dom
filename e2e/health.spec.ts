import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile } from './app/fixtures'
import { pressShortcut } from './app/keys'

// Saúde dos dados in the built app: reached from Configurações › Dados and from the palette; a
// vault with a broken link, a note with no links, a repeated card, an empty file and a reading
// with a link that is not http(s) gets each in its section; a finding opens its note; "Criar a
// nota" creates the missing note and the link leaves the report. Opening the screen writes
// nothing; a vault with nothing to tidy says so calmly.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const card = (id: string) => `\`\`\`card\nid: ${id}\nfront: Pergunta\nback: Resposta\n\`\`\`\n`

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function openFromSettings(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Configurações' }).click()
  await page.getByRole('link', { name: 'Dados' }).click()
  await page.getByRole('link', { name: 'Ver a saúde dos dados' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Saúde dos dados' })).toBeVisible()
}

test.describe('saúde dos dados', () => {
  test('what to tidy, by kind; a finding opens; "Criar a nota" fixes a broken link', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await app.open()
    await createVault(page)
    await writeVaultFile(
      page,
      'notes/Grafos.md',
      `# Grafos\n\nVeja [[Árvores]] e [[Heaps]].\n\n${card('c-1')}`,
    )
    await writeVaultFile(page, 'notes/Heaps.md', `# Heaps\n\n${card('c-1')}`)
    await writeVaultFile(page, 'notes/Solta.md', 'Uma ideia sem links.\n')
    await writeVaultFile(page, 'notes/Vazia.md', '')
    await writeVaultFile(
      page,
      'reading/Palestra.md',
      '---\ntype: reading\ntitle: "Palestra"\nurl: "javascript:alert(1)"\nstatus: quero\n---\n',
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    const before = await vaultFiles(page)

    await openFromSettings(page)
    await expect(page.getByText(/^\d+ coisas para arrumar: /u)).toBeVisible()
    const sections = page.locator('.hl').getByRole('heading', { level: 2 })
    await expect(sections).toHaveText([
      /^Links quebrados1$/u,
      /^Notas soltas1$/u,
      /^Cartões repetidos1$/u,
      /^Arquivos vazios1$/u,
      /^Leituras com problema1$/u,
    ])
    const links = page.getByRole('region', { name: /^Links quebrados/ })
    await expect(links.getByText('Linha 3')).toBeVisible()
    await expect(links.getByText('Procura “Árvores”')).toBeVisible()
    await expect(page.getByRole('region', { name: /^Notas soltas/ })).toContainText('Solta')
    await expect(page.getByRole('region', { name: /^Cartões repetidos/ })).toContainText('c-1')
    await expect(page.getByRole('region', { name: /^Leituras com problema/ })).toContainText(
      'o link não é http nem https e foi ignorado',
    )
    // Looking writes nothing.
    expect(await vaultFiles(page)).toEqual(before)

    // ---- a finding opens where it is ------------------------------------------------------------
    await page
      .getByRole('region', { name: /^Notas soltas/ })
      .getByRole('link', { name: 'Solta' })
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Solta' })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1, name: 'Saúde dos dados' })).toBeVisible()
    // A broken link opens its note with the keyboard on the link itself, selected.
    await page
      .getByRole('region', { name: /^Links quebrados/ })
      .getByRole('link', { name: 'Grafos' })
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos' }).first()).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Texto da nota Grafos' })).toBeFocused()
    await expect.poll(() => page.evaluate(() => String(window.getSelection()))).toBe('Árvores')

    // ---- back by the palette; "Criar a nota" --------------------------------------------------
    await pressShortcut(page, 'Mod+K')
    await page.keyboard.type('Saúde dos dados')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Saúde dos dados' })).toBeVisible()
    await page.getByRole('button', { name: 'Criar a nota “Árvores”, citada em Grafos' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Árvores' })).toBeVisible()
    await expect
      // WebKit on macOS reports stored names in NFD; vault paths are NFC.
      .poll(async () =>
        Object.keys(await vaultFiles(page)).some(
          (path) => path.normalize('NFC') === 'notes/Árvores.md',
        ),
      )
      .toBe(true)
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1, name: 'Saúde dos dados' })).toBeVisible()
    await expect(page.getByRole('region', { name: /^Links quebrados/ })).toHaveCount(0)
  })

  test('a vault with nothing to tidy is told so calmly', async ({ app }) => {
    const { page } = app
    await app.open()
    await createVault(page)
    await pressShortcut(page, 'Mod+K')
    await page.keyboard.type('Saúde dos dados')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Saúde dos dados' })).toBeVisible()
    await expect(page.getByText('Tudo em ordem.')).toBeVisible()
    await expect(page.locator('.hl').getByRole('heading', { level: 2 })).toHaveCount(0)
  })
})
