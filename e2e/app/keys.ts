import type { Page } from '@playwright/test'

/**
 * Presses one of the app's own shortcuts, written with Mod ('Mod+K'), with the modifier the app
 * announces on its search button. Playwright's ControlOrMeta follows the machine running the
 * tests, while the app follows the browser it runs in, and the device presets emulate a Windows
 * browser on a Mac (Desktop Chrome there gets Ctrl; Desktop Safari gets ⌘).
 *
 * Text editing in a field (select all, undo) is the browser's, not the app's, and follows the
 * machine: press ControlOrMeta for those.
 */
export async function pressShortcut(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}
