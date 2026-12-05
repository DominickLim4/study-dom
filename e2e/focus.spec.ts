import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Focus and the study history in the built app: a session started from the top bar keeps running
// across a reload with less time left; a session prepared in the device store as started ten
// minutes ago is ended and its minutes show on Home; a prepared log draws studied days and a
// review forecast on the retention line. No request leaves the app's address.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DEVICE = 'web-aaaaaaaaaaaa'
const MIN = 60_000
const DAY = 86_400_000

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

/** Seconds left, as the timer in the top bar says it ("Foco: faltam 24:59"). */
async function secondsLeft(page: Page): Promise<number> {
  const label = (await page.locator('.focus-trigger').getAttribute('aria-label')) ?? ''
  const match = /faltam (\d+):(\d+)/u.exec(label)
  if (match === null) throw new Error(`no time in "${label}"`)
  return Number(match[1]) * 60 + Number(match[2])
}

/** Puts values in the device store (IndexedDB) of the open app, as an earlier visit would have. */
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

/** The id in the vault's own vault.json (not the name of its folder in the browser's storage). */
async function vaultId(page: Page): Promise<string> {
  const files = await vaultFiles(page)
  const record = files['.studydom/vault.json'] ?? ''
  return (JSON.parse(record.slice(record.indexOf(' ') + 1)) as { vaultId: string }).vaultId
}

/** The focus minutes in Perfil's Progresso (today, this week, all time). */
function minutesRow(page: Page) {
  return page.locator('.pf-progress tbody tr').filter({ hasText: 'Minutos de foco' })
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

test.describe('focus', () => {
  test('a session started in the top bar survives a reload with less time left', async ({
    app,
  }) => {
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await page.getByRole('button', { name: 'Foco: iniciar uma sessão' }).click()
    await page
      .getByRole('dialog', { name: 'Sessão de foco' })
      .getByRole('button', { name: '25 min' })
      .click()
    await expect(page.locator('.focus-trigger')).toHaveAttribute(
      'aria-label',
      /Foco: faltam 2[45]:\d\d/u,
    )
    await expect(page).toHaveTitle(/^2[45]:\d\d · /u)
    const before = await secondsLeft(page)
    await page.waitForTimeout(2100)
    await page.reload()
    await expect(page.locator('.focus-trigger')).toHaveAttribute('aria-label', /Foco: faltam/u)
    expect(await secondsLeft(page)).toBeLessThan(before)
    expect(await secondsLeft(page)).toBeGreaterThan(before - 60)

    // Paused, the time stays; ended before the minimum, nothing is recorded.
    await page.locator('.focus-trigger').click()
    const panel = page.getByRole('dialog', { name: 'Sessão de foco' })
    await panel.getByRole('button', { name: 'Pausar' }).click()
    await expect(page.locator('.focus-trigger')).toHaveAttribute('aria-label', /Foco pausado/u)
    await panel.getByRole('button', { name: 'Encerrar' }).click()
    await expect(page.getByText(/menos de 1 min: descartada/u).first()).toBeVisible()
    await expect(page.locator('.focus-trigger')).toHaveAttribute(
      'aria-label',
      'Foco: iniciar uma sessão',
    )
    expect(outside).toEqual([])
  })

  test('a session that started ten minutes ago is ended and its minutes show in Perfil and on Home', async ({
    app,
  }) => {
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    const id = await vaultId(page)
    await writeDeviceStore(page, {
      'device-id': DEVICE,
      [`focus-session:${id}`]: {
        v: 1,
        id: '01JC0000000000000000000001',
        device: DEVICE,
        startedAt: new Date(Date.now() - 10 * MIN).toISOString(),
        plannedMs: 25 * MIN,
        pauses: [],
      },
    })
    await page.reload()
    await expect(page.locator('.focus-trigger')).toHaveAttribute(
      'aria-label',
      /Foco: faltam 1[45]:/u,
    )
    await go(page, '#/perfil')
    await expect(minutesRow(page).locator('td').first()).toHaveText('0')

    await page.locator('.focus-trigger').click()
    await page
      .getByRole('dialog', { name: 'Sessão de foco' })
      .getByRole('button', { name: 'Encerrar' })
      .click()
    await expect(
      page.getByText('Sessão de foco encerrada: 10 min registrados.').first(),
    ).toBeVisible()
    await expect(minutesRow(page).locator('td').first()).toHaveText('10')
    await go(page, '#/')
    await expect(page.locator('.retention-day[data-side="today"][data-studied]')).toHaveCount(1)
    expect(outside).toEqual([])
  })

  test('a prepared log draws studied days and the review forecast on the retention line', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app)
    const now = Date.now()
    const focus = (n: number, daysAgo: number, minutes: number) => {
      const end = now - daysAgo * DAY
      return {
        v: 1,
        id: `01JC00000000000000000000F${String(n)}`,
        at: new Date(end).toISOString(),
        device: DEVICE,
        type: 'focus',
        startedAt: new Date(end - minutes * MIN).toISOString(),
        durationMs: minutes * MIN,
      }
    }
    const review = {
      v: 1,
      id: '01JC00000000000000000000R1',
      at: new Date(now - DAY).toISOString(),
      device: DEVICE,
      type: 'review',
      item: 'c-grafo',
      kind: 'card',
      rating: 3,
    }
    const events = [focus(1, 5, 30), focus(2, 3, 50), focus(3, 2, 20), review].sort((a, b) =>
      a.at.localeCompare(b.at),
    )
    for (const event of events) {
      await writeVaultFile(
        page,
        `.studydom/log/${DEVICE}/${event.at.slice(0, 7)}-${event.id}.jsonl`,
        `${JSON.stringify(event)}\n`,
      )
    }
    await writeVaultFile(
      page,
      'notes/Grafos.md',
      '```card\nid: c-grafo\nfront: O que é um grafo?\nback: Vértices e arestas.\n```\n',
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await expect(page.locator('.retention-day[data-studied]')).toHaveCount(4)
    await expect(page.locator('.retention-caption')).toContainText('Estudo em 4 dias')
    await expect(page.locator('.retention-caption')).toContainText('100 minutos de foco')
    await expect(page.locator('.retention-caption')).toContainText('1 revisão prevista')
    await expect(
      page.locator('.retention-day[data-side="future"] .retention-mark:not([data-zero])'),
    ).toHaveCount(1)
    // The days are also said in words: on focus, today, then the day before with the arrows.
    await page.locator('.retention').focus()
    await expect(page.locator('.retention-caption')).toContainText('hoje:')
  })
})
