import type { Page } from '@playwright/test'
import { expect, test, vaultFiles } from './app/fixtures'
import { pressShortcut } from './app/keys'

// "Organizar Início" in the built app, by keyboard alone: a block moved up and another hidden,
// the choice kept in the vault's settings (`home.blocks`) and shown again after a reload, then
// "Restaurar o padrão"; and the palette opens it from another screen.

const greeting = /^Bo(m dia|a tarde|a noite)\./

/** Início's panels and its "Fechar o dia" entry, top to bottom, by name. */
async function blocks(page: Page): Promise<string[]> {
  return page
    .locator('.home-blocks')
    .evaluate((list) =>
      [...list.querySelectorAll('.ui-panel[aria-labelledby], .home-close[aria-labelledby]')].map(
        (section) =>
          document.getElementById(section.getAttribute('aria-labelledby') ?? '')?.textContent ?? '',
      ),
    )
}

async function storedBlocks(page: Page): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    try {
      const entry = (await vaultFiles(page))['.studydom/settings.json']
      if (entry === undefined) return undefined
      const settings = JSON.parse(entry.slice(entry.indexOf(' ') + 1)) as {
        home?: { blocks?: unknown }
      }
      return settings.home?.blocks
    } catch (error) {
      if (attempt >= 5) throw error
    }
  }
}

test.describe('Organizar Início', () => {
  test('moves and hides blocks by keyboard, keeps them in the vault, and restores', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect.poll(() => blocks(page)).toEqual(['Para hoje', 'Continuar', 'Fechar o dia'])

    const open = page.getByRole('button', { name: 'Organizar Início' })
    await open.focus()
    await page.keyboard.press('Enter')
    const panel = page.getByRole('region', { name: 'Organizar Início' })
    await expect(panel.getByRole('heading', { name: 'Organizar Início' })).toBeFocused()

    // "Continuar" goes up one place, from its handle.
    await panel.getByRole('button', { name: /^Continuar, 5 de 6: mover/u }).focus()
    await page.keyboard.press('ArrowUp')
    await expect(panel.getByText('Continuar agora é 4 de 6.')).toBeAttached()
    await expect(panel.getByRole('button', { name: /^Continuar, 4 de 6: mover/u })).toBeFocused()

    // "Fechar o dia" is hidden, by its switch.
    const closeDay = panel.getByRole('switch', { name: 'Fechar o dia' })
    await closeDay.focus()
    await page.keyboard.press('Space')
    await expect(closeDay).not.toBeChecked()

    await panel.getByRole('button', { name: 'Pronto' }).focus()
    await page.keyboard.press('Enter')
    await expect(open).toBeFocused()
    await expect.poll(() => blocks(page)).toEqual(['Continuar', 'Para hoje'])
    await expect
      .poll(() => storedBlocks(page))
      .toEqual([
        { id: 'study-now' },
        { id: 'first-steps' },
        { id: 'retention' },
        { id: 'continue' },
        { id: 'today' },
        { id: 'close-day', hidden: true },
      ])

    // ---- kept: the same after a reload -------------------------------------------------------
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect.poll(() => blocks(page)).toEqual(['Continuar', 'Para hoje'])

    // ---- the palette opens it from another screen; "Restaurar o padrão" brings all back -----
    await page.getByRole('link', { name: 'Tarefas' }).first().click()
    await pressShortcut(page, 'Mod+K')
    await page.keyboard.type('organizar início')
    await expect(
      page.getByRole('dialog', { name: 'Paleta de comandos' }).getByRole('option', {
        name: /^Organizar Início/u,
      }),
    ).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(panel.getByRole('heading', { name: 'Organizar Início' })).toBeFocused()
    await panel.getByRole('button', { name: 'Restaurar o padrão' }).click()
    await expect(panel.getByRole('button', { name: 'Pronto' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect.poll(() => blocks(page)).toEqual(['Para hoje', 'Continuar', 'Fechar o dia'])
    await expect
      .poll(() => storedBlocks(page))
      .toEqual([
        { id: 'study-now' },
        { id: 'first-steps' },
        { id: 'retention' },
        { id: 'today' },
        { id: 'continue' },
        { id: 'close-day' },
      ])
  })
})
