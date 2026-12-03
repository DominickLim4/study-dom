import { readFile, writeFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import {
  expect,
  removeVaultFile,
  test,
  vaultFiles,
  writePointer,
  writeVaultFile,
} from './app/fixtures'

// The real app, built for production, in a real browser profile. See e2e/app/fixtures.ts for
// how each test gets storage of its own.

const greeting = /^Bo(m dia|a tarde|a noite)\./

/**
 * The modifier the app itself announces on its search button. Playwright's ControlOrMeta follows
 * the machine running the tests, while the app follows the browser it runs in, and the device
 * presets emulate a Windows browser on a Mac.
 */
async function press(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function openDataSettings(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Configurações' }).click()
  await page.getByRole('link', { name: 'Dados' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dados' })).toBeVisible()
}

async function vaultIdShown(page: Page): Promise<string> {
  const row = page.locator('.settings-facts > div').filter({ hasText: 'Identificador' })
  return (await row.locator('dd').textContent()) ?? ''
}

test.describe('first run', () => {
  test('creates the vault, which is still open after a reload', async ({ app }) => {
    await app.open()
    await expect(
      app.page.getByRole('heading', { level: 1, name: 'Seus estudos ficam guardados aqui' }),
    ).toBeVisible()

    await createVault(app.page)
    await expect(app.page.getByText('Ainda não há nada guardado')).toBeVisible()

    await app.page.reload()
    await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    expect(Object.keys(await vaultFiles(app.page))).toEqual(['.studydom/vault.json'])
  })
})

test.describe('export and import', () => {
  test('exporting downloads a zip that imports back', async ({ app }, testInfo) => {
    await app.open()
    await createVault(app.page)
    await writeVaultFile(app.page, 'notes/grafos.md', '# Grafos\n')
    await openDataSettings(app.page)
    const vaultId = await vaultIdShown(app.page)

    const downloading = app.page.waitForEvent('download')
    await app.page.getByRole('button', { name: 'Fazer cópia de segurança' }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/^study-dom-export-\d{4}-\d{2}-\d{2}\.zip$/)
    const zipPath = testInfo.outputPath(download.suggestedFilename())
    await download.saveAs(zipPath)
    expect((await readFile(zipPath)).subarray(0, 2).toString('latin1')).toBe('PK')
    await expect(app.page.getByText(/^Cópia salva: study-dom-export-/)).toBeVisible()
    await expect(
      app.page.locator('.settings-facts > div').filter({ hasText: 'Última cópia' }),
    ).not.toContainText('Nunca')

    // Lose the note, then bring it back from the export.
    await removeVaultFile(app.page, 'notes/grafos.md')
    await app.page.getByLabel('Arquivo da cópia de segurança').setInputFiles(zipPath)
    const confirm = app.page.getByRole('alertdialog', { name: 'Substituir seus dados?' })
    await expect(confirm).toContainText('2 arquivos')
    await confirm.getByRole('button', { name: 'Substituir meus dados' }).click()

    await expect(app.page.getByText('Cópia restaurada: 2 arquivos.')).toBeVisible()
    const files = await vaultFiles(app.page)
    expect(Object.keys(files).sort()).toEqual(['.studydom/vault.json', 'notes/grafos.md'])
    expect(files['notes/grafos.md']).toMatch(/ # Grafos\n$/)
    expect(await vaultIdShown(app.page)).toBe(vaultId)
  })

  test('an invalid file shows its error and keeps the vault (F3)', async ({ app }, testInfo) => {
    await app.open()
    await createVault(app.page)
    await writeVaultFile(app.page, 'notes/minha-nota.md', 'conteúdo que não pode sumir\n')
    await openDataSettings(app.page)
    const before = await vaultFiles(app.page)
    const notZip = testInfo.outputPath('notas.zip')
    await writeFile(notZip, 'isto não é um zip')

    await app.page.getByLabel('Arquivo da cópia de segurança').setInputFiles(notZip)

    await expect(app.page.getByRole('alert')).toContainText(
      'Este arquivo não é uma cópia de segurança do study-dom.',
    )
    await expect(app.page.getByRole('alertdialog')).toHaveCount(0)
    expect(await vaultFiles(app.page)).toEqual(before)
  })
})

test.describe('command palette', () => {
  test('opens with Mod+K and works with the keyboard alone', async ({ app }) => {
    await app.open()
    await createVault(app.page)

    await press(app.page, 'Mod+k')
    const palette = app.page.getByRole('dialog', { name: 'Paleta de comandos' })
    await expect(palette).toBeVisible()
    await expect(palette.getByRole('combobox')).toBeFocused()

    await app.page.keyboard.type('configura')
    await app.page.keyboard.press('Enter')
    await expect(palette).toBeHidden()
    await expect(app.page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeFocused()

    await press(app.page, 'Mod+k')
    await expect(palette).toBeVisible()
    await app.page.keyboard.press('ArrowDown')
    await app.page.keyboard.press('ArrowUp')
    await expect(palette.getByRole('option', { name: 'Ir para Início' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await app.page.keyboard.press('Enter')
    await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeFocused()

    await press(app.page, 'Mod+k')
    await expect(palette).toBeVisible()
    await app.page.keyboard.press('Escape')
    await expect(palette).toBeHidden()
  })

  test('toggles the theme and remembers it after a reload', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    const html = app.page.locator('html')
    const before = await html.getAttribute('data-theme')
    const after = before === 'dark' ? 'light' : 'dark'

    await press(app.page, 'Mod+k')
    await app.page.keyboard.type('alternar tema')
    // Enter runs the row chosen on screen: wait until the filter has put this one there.
    await expect(app.page.getByRole('option', { name: /Alternar tema/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await app.page.keyboard.press('Enter')
    await expect(html).toHaveAttribute('data-theme', after)

    await app.page.reload()
    await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect(html).toHaveAttribute('data-theme', after)
  })

  test('collapses the sidebar with Mod+B and remembers it', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    const shell = app.page.locator('.app-shell')

    await press(app.page, 'Mod+b')
    await expect(shell).toHaveAttribute('data-sidebar', 'collapsed')
    await expect(app.page.getByRole('navigation', { name: 'Principal' })).toBeHidden()

    await app.page.reload()
    await expect(shell).toHaveAttribute('data-sidebar', 'collapsed')
    await app.page.getByRole('button', { name: 'Mostrar barra lateral' }).click()
    await expect(shell).toHaveAttribute('data-sidebar', 'expanded')
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the menu opens, navigates and closes', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await expect(app.page.getByRole('navigation', { name: 'Principal' })).toBeHidden()
    const menuButton = app.page.getByRole('button', { name: 'Abrir menu' })

    await menuButton.click()
    const menu = app.page.getByRole('dialog', { name: 'study-dom' })
    await expect(menu).toBeVisible()
    await app.page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(menuButton).toBeFocused()

    await menuButton.click()
    await menu.getByRole('link', { name: 'Configurações' }).click()
    await expect(menu).toBeHidden()
    await expect(app.page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible()

    const width = await app.page.evaluate(() => document.documentElement.scrollWidth)
    expect(width).toBeLessThanOrEqual(390)
  })
})

test.describe('when the vault cannot be opened', () => {
  test('storage that is unavailable shows its own screen, not a blank page (F4)', async ({
    app,
  }) => {
    await app.context.addInitScript(() => {
      // As in a private window in Safari: the page gets no file storage at all.
      Reflect.deleteProperty(StorageManager.prototype, 'getDirectory')
    })

    await app.open()

    await expect(
      app.page.getByRole('heading', {
        level: 1,
        name: 'Este navegador não está dando armazenamento ao study-dom',
      }),
    ).toBeVisible()
    await expect(app.page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
  })

  test('a private window in WebKit shows the unavailable screen (F4)', async ({
    browser,
    browserName,
    app,
  }) => {
    test.skip(browserName !== 'webkit', 'only WebKit refuses file storage in ephemeral contexts')
    const ephemeral = await browser.newContext()
    const page = await ephemeral.newPage()

    await page.goto(app.server.url)

    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Este navegador não está dando armazenamento ao study-dom',
      }),
    ).toBeVisible()
    await ephemeral.close()
  })

  for (const [name, content, heading] of [
    [
      'a damaged vault.json',
      '{ isto não é json',
      'Um arquivo de controle dos seus dados está danificado',
    ],
    [
      'a vault.json from a newer version',
      JSON.stringify({ schemaVersion: 99, vaultId: 'x', createdAt: 'y' }),
      'Seus dados são de uma versão mais nova do study-dom',
    ],
  ] as const) {
    test(`${name} shows its screen and nothing is written (F5)`, async ({ app }) => {
      await app.open()
      await createVault(app.page)
      await writeVaultFile(app.page, 'notes/a.md', 'não mexer\n')
      await writeVaultFile(app.page, '.studydom/vault.json', content)
      const before = await vaultFiles(app.page)

      await app.page.reload()

      await expect(app.page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
      await app.page.waitForTimeout(300)
      expect(await vaultFiles(app.page)).toEqual(before)
    })
  }

  test('an unreadable record of the active vault shows its screen', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await writePointer(app.page, 'not a vault id')

    await app.page.reload()

    await expect(
      app.page.getByRole('heading', { level: 1, name: 'Não foi possível encontrar seus dados' }),
    ).toBeVisible()
    await expect(app.page.getByText(/Não limpe os dados do site/)).toBeVisible()
  })
})

test.describe('two tabs', () => {
  test('a tab follows a vault imported in another tab', async ({ app }, testInfo) => {
    await app.open()
    await createVault(app.page)
    await openDataSettings(app.page)
    const downloading = app.page.waitForEvent('download')
    await app.page.getByRole('button', { name: 'Fazer cópia de segurança' }).click()
    const zipPath = testInfo.outputPath('vault.zip')
    await (await downloading).saveAs(zipPath)

    const other = await app.newTab()
    await expect(other.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await writeVaultFile(other, 'notes/so-aqui.md', 'x')
    await other.reload()
    await expect(
      other.getByRole('region', { name: 'Notas recentes' }).getByRole('link', { name: /so-aqui/ }),
    ).toBeVisible()

    // The first tab replaces the vault with the export, which has no note.
    await app.page.getByLabel('Arquivo da cópia de segurança').setInputFiles(zipPath)
    await app.page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Substituir meus dados' })
      .click()
    await expect(app.page.getByText('Cópia restaurada: 1 arquivo.')).toBeVisible()

    await expect(other.getByText('Ainda não há nada guardado')).toBeVisible()
  })
})
