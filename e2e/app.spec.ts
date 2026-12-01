import { expect, test } from '@playwright/test'

test('the built app loads under a subpath with all of its assets', async ({ page, baseURL }) => {
  const failedResponses: string[] = []
  const consoleErrors: string[] = []
  page.on('response', (response) => {
    if (response.status() >= 400) {
      failedResponses.push(`${String(response.status())} ${response.url()}`)
    }
  })
  page.on('requestfailed', (request) => failedResponses.push(`failed ${request.url()}`))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })

  await page.goto('./')

  await expect(page).toHaveTitle('study-dom')
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
  await expect(
    page.getByRole('main').getByRole('heading', { level: 1, name: 'study-dom' }),
  ).toBeVisible()

  const scriptSources = await page
    .locator('script[src]')
    .evaluateAll((scripts) => scripts.map((script) => script.getAttribute('src') ?? ''))
  expect(scriptSources.length).toBeGreaterThan(0)
  for (const src of scriptSources) {
    expect(src).toMatch(/^\.\//)
  }

  const loadedScripts = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => name.endsWith('.js')),
  )
  expect(loadedScripts.length).toBeGreaterThan(0)
  for (const url of loadedScripts) {
    expect(url.startsWith(`${baseURL ?? ''}assets/`)).toBe(true)
  }

  expect(failedResponses).toEqual([])
  expect(consoleErrors).toEqual([])
})
