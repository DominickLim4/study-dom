import type { Locator, Page } from '@playwright/test'
import { expect, readDeviceValue, test, type AppFixture } from './app/fixtures'

// The guides: on the first visit to each area a guided tour points at the parts of the screen,
// step by step, with Próximo, Voltar, Pular, the arrow keys and Esc; once it ends, however it
// ends, it does not start again on that device; "Como usar esta tela" shows it again; and
// Configurações turns every guide off. The device starts as one that never chose anything: the
// menu bar, and guides on.

test.use({ device: {} })

const greeting = /^Bo(m dia|a tarde|a noite)\./

/** The balloon of an area's guide. */
function balloon(page: Page, area: string): Locator {
  return page.getByRole('dialog', { name: `Guia de ${area}` })
}

/** Any guide's balloon. */
function anyBalloon(page: Page): Locator {
  return page.locator('.tour-balloon')
}

function opening(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Por onde quer começar?' })
}

/** Creates the vault and skips the opening that follows: Início is on screen. */
async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await opening(page).getByRole('button', { name: 'Pular' }).click()
  await expect(opening(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

/** "2 de 6" → [2, 6]. */
async function progress(tour: Locator): Promise<[number, number]> {
  const text = (await tour.locator('.tour-progress').textContent()) ?? ''
  const match = /^(\d+) de (\d+)$/.exec(text.trim())
  expect(match, `progress "${text}"`).not.toBeNull()
  return [Number(match?.[1]), Number(match?.[2])]
}

/**
 * The device holds `area` among the guides already shown. The app writes it in the background as
 * the guide ends; a reload a few milliseconds later, faster than any hand, would come before it.
 */
async function expectSeenOnDevice(page: Page, area: string): Promise<void> {
  await expect.poll(() => readDeviceValue(page, 'tours-seen')).toContain(area)
}

/** No guide shows, even after the time one would take to start. */
async function expectNoGuide(page: Page): Promise<void> {
  // A guide waits for its screen to settle (about half a second) before it starts.
  await page.waitForTimeout(1500)
  await expect(anyBalloon(page)).toHaveCount(0)
}

test('the guide of Início starts by itself after the vault is created and is walked by mouse and keyboard', async ({
  app,
}) => {
  const page = await createVault(app)
  const tour = balloon(page, 'Início')
  await expect(tour).toBeVisible()
  await expect(tour).toBeFocused()
  await expect(tour.getByRole('heading', { name: 'Seu dia num relance' })).toBeVisible()
  const [first, total] = await progress(tour)
  expect(first).toBe(1)
  expect(total).toBeGreaterThanOrEqual(5)
  // The first step points at the greeting, below it: the balloon sits next to its part.
  await expect(tour).toHaveAttribute('data-side', /^(bottom|top|left|right)$/)
  await expect(tour.getByRole('button', { name: 'Voltar' })).toHaveCount(0)

  await tour.getByRole('button', { name: 'Próximo' }).click()
  expect((await progress(tour))[0]).toBe(2)
  await page.keyboard.press('ArrowRight')
  expect((await progress(tour))[0]).toBe(3)
  await page.keyboard.press('ArrowLeft')
  expect((await progress(tour))[0]).toBe(2)
  await tour.getByRole('button', { name: 'Voltar' }).click()
  expect((await progress(tour))[0]).toBe(1)

  // To the end: the navigation's step points at the menu bar, the last one at the "?" button.
  for (let at = 1; at < total; at += 1) await page.keyboard.press('ArrowRight')
  expect((await progress(tour))[0]).toBe(total)
  await expect(tour.getByRole('heading', { name: 'Ajuda sempre à mão' })).toBeVisible()
  await expect(tour).not.toHaveAttribute('data-side', 'center')
  await tour.getByRole('button', { name: 'Concluir' }).click()
  await expect(tour).toHaveCount(0)

  // Seen on this device: a reload does not bring it back.
  await expectSeenOnDevice(page, 'home')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  await expectNoGuide(page)
})

test('no guide starts over the opening; choosing an area there starts that area’s guide', async ({
  app,
}) => {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(opening(page)).toBeVisible()
  await expect(anyBalloon(page)).toHaveCount(0)
  await opening(page)
    .getByRole('button', { name: /^Roadmaps\b/ })
    .click()
  await expect(opening(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
  const tracks = balloon(page, 'Roadmaps')
  await expect(tracks).toBeVisible()
  await expect(tracks).toBeFocused()
  expect(await progress(tracks)).toEqual([1, 4])
})

test('a reload in the middle of the opening starts no guide under it', async ({ app }) => {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(opening(page)).toBeVisible()
  await page.reload()
  await expect(opening(page)).toBeVisible()
  await expectNoGuide(page)
  await page.keyboard.press('Escape')
  await expect(opening(page)).toHaveCount(0)
  await expect(balloon(page, 'Início')).toBeVisible()
})

test('Pular and Esc end a guide; each area starts its own once; "?" shows it again', async ({
  app,
}) => {
  const page = await createVault(app)
  const home = balloon(page, 'Início')
  await expect(home).toBeVisible()
  await home.getByRole('button', { name: 'Pular o guia' }).click()
  await expect(home).toHaveCount(0)

  await go(page, '#/tracks')
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
  const tracks = balloon(page, 'Roadmaps')
  await expect(tracks).toBeVisible()
  await expect(tracks.getByRole('heading', { name: 'Mapas do que estudar' })).toBeVisible()
  expect(await progress(tracks)).toEqual([1, 4])
  await page.keyboard.press('ArrowRight')
  await expect(tracks.getByRole('heading', { name: 'Novo roadmap' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tracks).toHaveCount(0)

  await expectSeenOnDevice(page, 'tracks')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
  await expectNoGuide(page)

  // "?" in the top bar shows the guide of the screen again, from its first step.
  await page.getByRole('button', { name: 'Como usar esta tela' }).click()
  await expect(tracks).toBeVisible()
  expect(await progress(tracks)).toEqual([1, 4])
  await page.keyboard.press('Escape')
  await expect(tracks).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Como usar esta tela' })).toBeFocused()

  // And so does the palette's command.
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  await page.keyboard.press(`${announced?.startsWith('Meta') === true ? 'Meta' : 'Control'}+k`)
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await expect(palette).toBeVisible()
  await page.keyboard.type('>Mostrar o guia desta tela')
  await palette.getByRole('option', { name: 'Mostrar o guia desta tela', exact: true }).click()
  await expect(palette).toBeHidden()
  await expect(tracks).toBeVisible()
  await expect(tracks).toBeFocused()
})

test('with guides off in Configurações nothing starts, and "Ver os guias de novo" brings them back', async ({
  app,
}) => {
  const page = await createVault(app)
  await expect(balloon(page, 'Início')).toBeVisible()
  await page.keyboard.press('Escape')

  await go(page, '#/configuracoes/acessibilidade')
  const settings = balloon(page, 'Configurações')
  await expect(settings).toBeVisible()
  await settings.getByRole('button', { name: 'Pular o guia' }).click()
  await expect(settings).toHaveCount(0)

  const toggle = page.getByRole('switch', { name: 'Mostrar os guias' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('button', { name: 'Como usar esta tela' })).toHaveCount(0)

  await go(page, '#/tracks')
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
  await expectNoGuide(page)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
  await expectNoGuide(page)

  // On again, and every guide from the start: Início's starts on the next visit.
  await go(page, '#/configuracoes/acessibilidade')
  await page.getByRole('switch', { name: 'Mostrar os guias' }).click()
  await page.getByRole('button', { name: 'Ver os guias de novo' }).click()
  await expect(page.getByText('Pronto: cada guia aparece de novo')).toBeVisible()
  // Not over the screen where the button was pressed.
  await expectNoGuide(page)
  await go(page, '#/')
  await expect(balloon(page, 'Início')).toBeVisible()
})

test.describe('with the sidebar', () => {
  test.use({ device: { 'nav-mode': 'sidebar' } })

  test('the navigation step points at the sidebar', async ({ app }) => {
    const page = await createVault(app)
    const tour = balloon(page, 'Início')
    await expect(tour).toBeVisible()
    while ((await tour.getByRole('heading').textContent()) !== 'Todas as partes do app') {
      await page.keyboard.press('ArrowRight')
    }
    // Beside the sidebar, which is as tall as the window.
    await expect(tour).toHaveAttribute('data-side', 'right')
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the balloon is a sheet at the bottom of the screen', async ({ app }) => {
    const page = await createVault(app)
    const tour = balloon(page, 'Início')
    await expect(tour).toBeVisible()
    await expect(tour).toHaveAttribute('data-side', 'sheet')
    // Once it has risen into place: the whole width, down to the bottom edge.
    await expect
      .poll(async () => {
        const box = await tour.boundingBox()
        return box === null ? null : [box.x, box.width, Math.round(box.y + box.height)]
      })
      .toEqual([0, 390, 844])
  })
})
