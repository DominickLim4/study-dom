// Opens the real app on the demo vault: builds the vault for "now", puts it and the device's
// preferences into a fresh browser profile, freezes the page's clock at that moment and waits
// for the first screen.

import type { Page } from '@playwright/test'
import { seedStorage, startSession, writeDevice, type Session } from './app.ts'
import { planImage } from './image.ts'
import { DEVICE, buildVault } from './vault.ts'

export interface Demo extends Session {
  vaultId: string
  now: Date
  /** Goes to an address of the app (the part after #) and waits for it to settle. */
  go: (hash: string) => Promise<void>
  /** Changes device preferences and reloads the app with them. */
  device: (values: Record<string, unknown>) => Promise<void>
}

/** What the device holds before the app first loads: no guides, no opening, no reminders. */
export function baseDevice(vaultId: string, now: Date): Record<string, unknown> {
  return {
    'nav-mode': 'menubar',
    theme: 'light',
    guides: 'off',
    'device-id': DEVICE,
    [`last-export:${vaultId}`]: new Date(now.getTime() - 26 * 3_600_000).toISOString(),
  }
}

export async function openDemo(
  viewport: { width: number; height: number },
  now: Date,
  extra: Record<string, unknown> = {},
): Promise<Demo> {
  const session = await startSession(viewport)
  const image = await planImage(session.page)
  await session.page.setViewportSize(viewport)
  const vault = await buildVault(now, image)
  await seedStorage(session, vault.vaultId, vault.files, {
    ...baseDevice(vault.vaultId, now),
    ...extra,
  })
  // Date.now() and new Date() return this moment; timers and animations keep running.
  await session.page.clock.setFixedTime(now)
  const { page, server } = session
  const go = async (hash: string) => {
    await page.goto(`${server.url}#${hash}`)
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 30_000 })
  }
  const device = async (values: Record<string, unknown>) => {
    await writeDevice(page, values)
    await page.reload()
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 30_000 })
  }
  await page.goto(server.url)
  await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 30_000 })
  return { ...session, vaultId: vault.vaultId, now, go, device }
}

/** Waits until no finite animation runs for a few frames (as e2e/app/settled.ts). */
export async function settled(page: Page, limitMs = 8_000): Promise<void> {
  await page.evaluate(async (limit) => {
    const end = performance.now() + limit
    const running = () =>
      document.getAnimations().filter((animation) => {
        const finish = animation.effect?.getComputedTiming().endTime
        return (
          typeof finish === 'number' &&
          Number.isFinite(finish) &&
          (animation.pending || animation.playState === 'running')
        )
      })
    let quiet = 0
    while (quiet < 6 && performance.now() < end) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      quiet = running().length === 0 ? quiet + 1 : 0
    }
  }, limitMs)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}
