import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Perfil in the built app: the name, bio and avatar are written to the vault and come back after a
// reload; a focus session and two reviews show as points, level progress, today's square of the
// grid, a badge and history entries; the grid is walked with the keyboard; the level up and the
// badges are said once in the status line.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DEVICE = 'web-aaaaaaaaaaaa'
const OTHER = 'web-bbbbbbbbbbbb'
const MIN = 60_000
// A 2×2 PNG, written here.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
)

async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Começar' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function writeDeviceStore(page: Page, values: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (entries) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('study-dom-local')
      request.onsuccess = () => {
        resolve(request.result)
      }
      request.onerror = () => {
        reject(new Error('no device store'))
      }
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('values', 'readwrite')
      for (const [key, value] of Object.entries(entries)) tx.objectStore('values').put(value, key)
      tx.oncomplete = () => {
        resolve()
      }
      tx.onerror = () => {
        reject(new Error('write failed'))
      }
    })
    db.close()
  }, values)
}

async function vaultId(page: Page): Promise<string> {
  const files = await vaultFiles(page)
  const record = files['.studydom/vault.json'] ?? ''
  return (JSON.parse(record.slice(record.indexOf(' ') + 1)) as { vaultId: string }).vaultId
}

/** A local 'AAAA-MM-DD' in the page's time zone, `daysAgo` days before today. */
function localDate(page: Page, daysAgo: number): Promise<string> {
  return page.evaluate((ago) => {
    const date = new Date()
    date.setDate(date.getDate() - ago)
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  }, daysAgo)
}

const chip = (page: Page) => page.locator('.app-sidebar .pf-chip')
const status = (page: Page) => page.locator('.app-announcement-line')

test.describe('profile', () => {
  test('name, bio and avatar are saved in the vault and survive a reload', async ({ app }) => {
    const { page } = app
    await createVault(app)
    await chip(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Perfil' })).toBeVisible()

    await page.getByRole('button', { name: 'Editar perfil' }).click()
    const dialog = page.getByRole('dialog', { name: 'Editar perfil' })
    // An image that is not one is refused where it was chosen.
    await dialog.getByTestId('profile-avatar-input').setInputFiles({
      name: 'foto.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not an image'),
    })
    await expect(dialog.getByRole('alert')).toHaveText(/não é a imagem que a extensão diz/)
    await dialog.getByTestId('profile-avatar-input').setInputFiles({
      name: 'foto.png',
      mimeType: 'image/png',
      buffer: PNG,
    })
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await expect(dialog.locator('.pf-avatar img')).toBeVisible()
    await dialog.getByRole('textbox', { name: 'Nome' }).fill('Ana Teste')
    await dialog.getByRole('textbox', { name: 'Bio' }).fill('Grafos de manhã.\nHeaps à noite.')
    await dialog.getByRole('button', { name: 'Salvar perfil' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: 'Ana Teste' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Ana Teste' })).toBeVisible()
    await expect(page.locator('.pf-bio')).toHaveText(/Grafos de manhã\.\s+Heaps à noite\./)
    await expect(page.locator('.pf-head-avatar img')).toBeVisible()
    await expect(chip(page)).toContainText('Ana Teste')
    const files = await vaultFiles(page)
    expect(Object.keys(files)).toContain('.studydom/avatar.png')
    expect(files['.studydom/settings.json']).toContain('Ana Teste')

    // Removing the image leaves the initials.
    await page.getByRole('button', { name: 'Editar perfil' }).click()
    await dialog.getByRole('button', { name: 'Remover imagem' }).click()
    await dialog.getByRole('button', { name: 'Salvar perfil' }).click()
    await expect(page.locator('.pf-head-avatar')).toHaveText('AT')
  })

  test('a focus session and reviews show as points, grid, badge, history and one celebration', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app)
    // The watcher has read the empty profile once: that is the baseline.
    await expect(chip(page)).toHaveAttribute('data-level', '1')
    const id = await vaultId(page)
    await writeDeviceStore(page, {
      'device-id': DEVICE,
      [`focus-session:${id}`]: {
        v: 1,
        id: '01JC0000000000000000000001',
        device: DEVICE,
        startedAt: new Date(Date.now() - 100 * MIN).toISOString(),
        plannedMs: 120 * MIN,
        pauses: [],
      },
    })
    // A hash change alone does not reload: go to Perfil, then reload to read the store again.
    await page.goto(`${app.server.url}#/perfil`)
    await page.reload()
    await expect(page.locator('.focus-trigger')).toHaveAttribute('aria-label', /Foco: faltam/u)
    await expect(page.getByRole('heading', { level: 1, name: 'Perfil' })).toBeVisible()
    await expect(page.locator('.pf-level-badge')).toHaveText('Nível 1')
    await expect(page.locator('.pf-level-text')).toHaveText('Faltam 100 pontos para o nível 2')
    await expect(page.locator('.pf-head-facts')).toContainText('estude hoje para começar')
    // How to earn points, with the real values, and the badges closest to being earned.
    const guide = page.getByRole('region', { name: 'Como ganhar pontos' })
    await expect(
      guide.getByRole('listitem').filter({ hasText: 'Concluir uma aula' }),
    ).toContainText('+15')
    const goals = page.getByRole('region', { name: 'Próximas conquistas' })
    await expect(goals.locator('.pf-goal')).toHaveCount(3)
    await expect(goals.locator('.pf-goal').first()).toContainText('Primeiros passos')

    await page.locator('.focus-trigger').click()
    await page
      .getByRole('dialog', { name: 'Sessão de foco' })
      .getByRole('button', { name: 'Encerrar' })
      .click()
    // 100 minutes: 100 points, level 2, and two badges at once.
    // Said after the session's own message, which it never hides.
    await expect(status(page)).toContainText('Sessão de foco encerrada')
    await expect(status(page)).toContainText('Nível 2!', { timeout: 15_000 })
    await expect(status(page)).toContainText(/Conquistas: .*Maratona \(bronze\)/)
    await expect(status(page)).toContainText('Primeiros passos')
    await expect(page.locator('.pf-level-badge')).toHaveText('Nível 2')
    await expect(page.locator('.pf-head-facts')).toContainText('100')
    await expect(page.locator('.pf-level-text')).toHaveText('Faltam 200 pontos para o nível 3')
    await expect(page.locator('.pf-head-facts')).toContainText('você já estudou hoje')
    await expect(page.getByRole('meter', { name: 'Caminho até o próximo nível' })).toHaveAttribute(
      'aria-valuetext',
      'Nível 2; faltam 200 pontos para o nível 3',
    )
    await expect(page.locator('.pf-cell[data-today]')).not.toHaveAttribute('data-level', '0')
    await expect(page.getByRole('button', { name: /^Maratona\s*, nível bronze/ })).toBeVisible()
    await expect(chip(page)).toHaveAttribute('data-level', '2')

    // Two reviews from another device, synced into the vault.
    const now = Date.now()
    const reviews = [1, 2].map((n) => ({
      v: 1,
      id: `01JC00000000000000000000R${String(n)}`,
      at: new Date(now - n * MIN).toISOString(),
      device: OTHER,
      type: 'review',
      item: 'c-grafo',
      kind: 'card',
      rating: 3,
    }))
    await writeVaultFile(
      page,
      `.studydom/log/${OTHER}/${new Date(now).toISOString().slice(0, 7)}.jsonl`,
      reviews.map((event) => `${JSON.stringify(event)}\n`).join(''),
    )
    await page.reload()
    await expect(page.locator('.pf-head-facts')).toContainText('104')
    await expect(page.locator('.pf-level-text')).toHaveText('Faltam 196 pontos para o nível 3')
    await expect(chip(page)).toHaveAttribute('data-level', '2')
    // Said once: after the reload, nothing to celebrate.
    await expect(status(page)).not.toContainText('Nível 2!')

    // The history: newest first, under "Hoje", with the points each earned.
    const today = page.getByRole('region', { name: 'Hoje' })
    await expect(today.locator('.pf-history-entry')).toHaveCount(3)
    await expect(
      today.locator('.pf-history-entry').filter({ hasText: 'Sessão de foco' }),
    ).toContainText('+100 pontos')
    await expect(
      today.locator('.pf-history-entry').filter({ hasText: 'Revisão de cartão' }),
    ).toHaveCount(2)

    // The grid with the keyboard: today first, up a day, left a week, End back to today.
    const [todayDate, yesterday, weekAgo] = await Promise.all([
      localDate(page, 0),
      localDate(page, 1),
      localDate(page, 8),
    ])
    const cell = (date: string) => page.locator(`.pf-cell[data-date="${date}"]`)
    await expect(cell(todayDate)).toHaveAttribute('tabindex', '0')
    await cell(todayDate).focus()
    await expect(cell(todayDate)).toHaveAttribute(
      'aria-label',
      /^hoje, .*: 104 pontos; 1 sessão de foco, 100 min, 2 revisões$/,
    )
    await expect(page.locator('.pf-grid-tip')).toContainText('104 pontos')
    await page.keyboard.press('ArrowUp')
    await expect(cell(yesterday)).toBeFocused()
    await expect(cell(yesterday)).toHaveAttribute('aria-label', /Nenhum estudo$/)
    await page.keyboard.press('ArrowLeft')
    await expect(cell(weekAgo)).toBeFocused()
    await page.keyboard.press('End')
    await expect(cell(todayDate)).toBeFocused()
    await expect(page.locator('.pf-grid-summary')).toContainText('1 dia de estudo no último ano')
  })

  test('a banner is added, its focal point moved by keys and by dragging, kept after a reload, and removed', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app)
    await chip(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Perfil' })).toBeVisible()
    // Without an image, the theme's pattern.
    await expect(page.locator('.pf-banner .pf-banner-pattern')).toBeVisible()

    await page.getByRole('button', { name: 'Adicionar banner' }).click()
    const dialog = page.getByRole('dialog', { name: 'Banner do perfil' })
    const input = dialog.getByTestId('profile-banner-input')
    // Refused where it is chosen: a page named as a picture, a type it does not take.
    await input.setInputFiles({
      name: 'mar.png',
      mimeType: 'image/png',
      buffer: Buffer.from('<p>'),
    })
    await expect(dialog.getByRole('alert')).toHaveText(/não é a imagem que a extensão diz/)
    await input.setInputFiles({ name: 'mar.html', mimeType: 'text/html', buffer: PNG })
    await expect(dialog.getByRole('alert')).toHaveText(/não é uma imagem aceita/)
    await input.setInputFiles({ name: 'mar.png', mimeType: 'image/png', buffer: PNG })
    await expect(dialog.getByRole('alert')).toHaveCount(0)

    // The point starts in the centre; Shift+arrow moves it a tenth.
    const point = dialog.getByRole('slider', { name: 'Ponto de foco do banner' })
    await expect(point).toHaveAttribute('aria-valuetext', '50% da esquerda, 50% do alto')
    await point.focus()
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('ArrowUp')
    await expect(point).toHaveAttribute('aria-valuetext', '60% da esquerda, 49% do alto')
    await dialog.getByRole('button', { name: 'Salvar banner' }).click()
    await expect(dialog).toHaveCount(0)
    const shown = page.locator('.pf-banner img')
    await expect(shown).toHaveCSS('object-position', '60% 49%')

    await page.reload()
    await expect(page.locator('.pf-banner img')).toHaveCSS('object-position', '60% 49%')
    let files = await vaultFiles(page)
    expect(Object.keys(files)).toContain('.studydom/banner.png')
    expect(files['.studydom/settings.json']).toMatch(
      /"bannerFocus":\s*\{\s*"x":\s*0\.6,\s*"y":\s*0\.49/u,
    )

    // Dragging on the image puts the point under the pointer; Cancelar keeps what was saved.
    await page.getByRole('button', { name: 'Ajustar banner' }).click()
    const frame = dialog.locator('.pf-focus-frame')
    const box = await frame.boundingBox()
    if (box === null) throw new Error('the adjuster has no box')
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8, { steps: 4 })
    await page.mouse.up()
    expect(Number(await point.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(18)
    expect(Number(await point.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(22)
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
    await expect(page.locator('.pf-banner img')).toHaveCSS('object-position', '60% 49%')

    // Removed: the pattern again, and nothing left in the vault.
    await page.getByRole('button', { name: 'Ajustar banner' }).click()
    await dialog.getByRole('button', { name: 'Remover imagem' }).click()
    await dialog.getByRole('button', { name: 'Salvar banner' }).click()
    await expect(page.locator('.pf-banner .pf-banner-pattern')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Adicionar banner' })).toBeVisible()
    files = await vaultFiles(page)
    expect(Object.keys(files).filter((path) => path.startsWith('.studydom/banner'))).toEqual([])
    expect(files['.studydom/settings.json']).not.toContain('bannerFocus')
  })

  test('a banner that is not an image, or that cannot be drawn, never breaks the profile', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app)
    // Synced from elsewhere: named as a PNG, and not one.
    await writeVaultFile(page, '.studydom/banner.png', 'not an image')
    await chip(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Perfil' })).toBeVisible()
    await expect(page.locator('.pf-banner .pf-banner-pattern')).toBeVisible()
    await expect(page.locator('.pf-banner img')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Editar perfil' })).toBeVisible()

    await page.getByRole('button', { name: 'Ajustar banner' }).click()
    const dialog = page.getByRole('dialog', { name: 'Banner do perfil' })
    await expect(dialog).toContainText('não é a imagem que a extensão diz')

    // A file that starts as a PNG and is broken inside: accepted by its first bytes, and the
    // screen falls back to the pattern where the browser cannot draw it.
    const broken = Buffer.concat([PNG.subarray(0, 16), Buffer.from('broken inside')])
    await dialog
      .getByTestId('profile-banner-input')
      .setInputFiles({ name: 'quebrada.png', mimeType: 'image/png', buffer: broken })
    await expect(
      dialog.getByText('Não foi possível mostrar essa imagem. Escolha outra.'),
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Salvar banner' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.pf-banner .pf-banner-pattern')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Perfil' })).toBeVisible()
  })
})
