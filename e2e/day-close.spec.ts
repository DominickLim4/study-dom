import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile } from './app/fixtures'
import { pressShortcut } from './app/keys'

// "Fechar o dia" in the built app, on an evening the test sets: Início's entry stands out from
// 18 h, the dialog sums the day (a task done today, one for tomorrow), "Como foi?" stays on the
// device until the day is closed, and closing appends a "## Fechamento" section to today's daily
// note, creating it. Closing again the same day appends a second section with the time, leaving
// the first as it was.

const greeting = /^Bo(m dia|a tarde|a noite)\./

function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The text of the vault's file at `path` (without the modification time vaultFiles adds). */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      const entry = (await vaultFiles(page))[path]
      return entry?.slice(entry.indexOf(' ') + 1)
    } catch (error) {
      // A walk that met a file being replaced (a write in progress) is tried again.
      if (attempt >= 5) throw error
    }
  }
}

test.describe('Fechar o dia', () => {
  test('sums the day, keeps "Como foi?" until closing, and appends to today’s note', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    const evening = new Date()
    evening.setHours(19, 30, 0, 0)
    const tomorrow = new Date(evening)
    tomorrow.setDate(tomorrow.getDate() + 1)
    const today = localDate(evening)
    const daily = `daily/${today}.md`
    await page.clock.install({ time: evening })

    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await writeVaultFile(
      page,
      'notes/Plano.md',
      `- [x] revisar BFS @done(${today})\n- [ ] estudar heaps @due(${localDate(tomorrow)})\n`,
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    // ---- in the evening, Início's entry stands out ---------------------------------------------
    const entry = page.getByRole('region', { name: 'Fechar o dia' })
    await expect(entry).toHaveAttribute('data-emphasis', '')
    await entry.getByRole('button', { name: 'Fechar o dia' }).click()
    const dialog = page.getByRole('dialog', { name: 'Fechar o dia' })
    await expect(dialog.getByRole('region', { name: 'Concluídas hoje' })).toContainText(
      'revisar BFS',
    )
    await expect(dialog.getByRole('region', { name: 'Para amanhã' })).toContainText('estudar heaps')
    const how = dialog.getByRole('textbox', { name: 'Como foi?' })
    await expect(how).toBeFocused()
    await page.keyboard.type('Rendeu bem.')

    // ---- "Como foi?" stays on the device: left, reloaded, opened from the palette ------------
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(await fileText(page, daily)).toBeUndefined()
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await pressShortcut(page, 'Mod+K')
    await page.keyboard.type('fechar o dia')
    await expect(
      page.getByRole('dialog', { name: 'Paleta de comandos' }).getByRole('option', {
        name: /^Fechar o dia/,
      }),
    ).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(how).toHaveValue('Rendeu bem.')

    // ---- closing writes the section, creating today's note ----------------------------------
    await dialog.getByRole('button', { name: 'Fechar o dia', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.app-announcement-line').first()).toContainText(
      'Dia fechado. O resumo está na nota de hoje.',
    )
    await expect.poll(() => fileText(page, daily)).toContain('## Fechamento\n')
    const first = (await fileText(page, daily)) ?? ''
    expect(first).toContain('Hoje: nenhum estudo registrado.')
    expect(first).toContain('Tarefas concluídas: revisar BFS.')
    expect(first).toContain('Para amanhã: estudar heaps.')
    expect(first).toContain('Rendeu bem.')
    await expect(entry).not.toHaveAttribute('data-emphasis')
    await expect(entry).toContainText('Você já fechou o dia hoje.')

    // ---- closing again appends a second closing, with its time ------------------------------
    await entry.getByRole('button', { name: 'Fechar o dia' }).click()
    await expect(dialog.getByText(/Você já fechou o dia hoje\./)).toBeVisible()
    await expect(how).toHaveValue('')
    await how.fill('Mais meia hora de heaps.')
    await dialog.getByRole('button', { name: 'Fechar o dia', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect
      .poll(() => fileText(page, daily))
      .toMatch(/\n## Fechamento \(\d\d:\d\d\)\n[\s\S]*Mais meia hora de heaps\.\n$/u)
    const both = (await fileText(page, daily)) ?? ''
    expect(both.startsWith(first)).toBe(true)
  })
})
