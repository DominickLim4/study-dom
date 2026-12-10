import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Locator, Page } from '@playwright/test'
import { expect, test, writeVaultFile, type AppFixture } from './app/fixtures'

// The web app's content policy (written into its page by the build): what a page of the app must
// not do is refused, and what the app does is not. Scripts inline or made from text, and images of
// other origins, are refused in the window; the code runner still runs JavaScript and Python, in
// its sandboxed frame inside the host document whose policy is the runner's (runner-host.html).
// Running Python offline after "Baixar tudo" is covered by e2e/offline.spec.ts. Every other spec
// fails on any violation (e2e/app/fixtures.ts); this one provokes them on purpose.

test.use({ policyViolations: 'record' })

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

test.describe('content policy', () => {
  test('the page carries a policy that refuses inline scripts, eval and other origins', async ({
    app,
  }) => {
    const page = await createVault(app)
    const policy = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content')
    expect(policy).toContain("default-src 'none'")
    const scriptSrc = policy?.split(';').find((part) => part.trim().startsWith('script-src '))
    expect(scriptSrc).toBeDefined()
    expect(scriptSrc).not.toMatch(/'unsafe-eval'|'unsafe-inline'|blob:|data:/u)

    // An inline script put into the page does not run.
    await page.evaluate(() => {
      const script = document.createElement('script')
      script.textContent = 'window.__injectedRan = true'
      document.head.append(script)
    })
    await expect
      .poll(() => app.violations.map((violation) => violation.directive))
      .toContain('script-src-elem')
    expect(await page.evaluate(() => 'injectedRan' in window || '__injectedRan' in window)).toBe(
      false,
    )

    // eval, run by the page itself (outside the test's own evaluation, which the browser exempts).
    const evalOutcome = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => {
            try {
              eval('1 + 1')
              resolve('ran')
            } catch (error) {
              resolve(error instanceof Error ? error.name : String(error))
            }
          }, 0)
        }),
    )
    expect(evalOutcome).toBe('EvalError')

    // A javascript: address that reached the page as a link runs nothing when followed.
    await page.evaluate(() => {
      const link = document.createElement('a')
      link.href = 'javascript:localStorage.injectedLinkRan=1'
      link.textContent = 'injected link'
      document.body.append(link)
    })
    const before = app.violations.length
    await page.getByText('injected link', { exact: true }).click()
    await expect.poll(() => app.violations.length).toBeGreaterThan(before)
    expect(await page.evaluate(() => localStorage.getItem('injectedLinkRan'))).toBeNull()
  })

  test('an image of another origin is never requested', async ({ app }) => {
    const hits: string[] = []
    const other = createServer((request, response) => {
      hits.push(request.url ?? '')
      response.writeHead(200, { 'content-type': 'image/gif' }).end()
    })
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
    try {
      const { port } = other.address() as AddressInfo
      const page = await createVault(app)
      const url = `http://127.0.0.1:${String(port)}/pixel.gif`
      await page.evaluate((src) => {
        const image = document.createElement('img')
        image.src = src
        document.body.append(image)
      }, url)
      await expect.poll(() => app.violations.map((violation) => violation.blocked)).toContain(url)
      expect(hits).toEqual([])
    } finally {
      await new Promise((resolve) => other.close(resolve))
    }
  })

  test('the code runner runs JavaScript and Python in its frame inside the host document', async ({
    app,
  }) => {
    test.setTimeout(150_000)
    const page = await createVault(app)

    const solve = async (title: string, lang: 'JavaScript' | 'Python', code: string) => {
      await page.getByRole('navigation').getByRole('link', { name: 'Problemas' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Problemas' })).toBeVisible()
      await page.getByRole('button', { name: 'Novo problema' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Novo problema' })
      await dialog.getByRole('textbox', { name: 'Título' }).fill(title)
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('radio', { name: lang }).check()
      await dialog.getByRole('textbox', { name: 'Nome da função' }).fill('double')
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('textbox', { name: 'Argumentos do caso 1' }).fill('21')
      await dialog.getByRole('textbox', { name: 'Resultado esperado do caso 1' }).fill('42')
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('button', { name: 'Criar problema' }).click()
      await expect(dialog).toBeHidden()
      const pane: Locator = page
        .locator('.prob-ws')
        .filter({ has: page.getByRole('heading', { name: title }) })
      await pane.locator('.cm-content').click()
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.press('Backspace')
      await page.keyboard.insertText(code)
      await pane.getByRole('button', { name: 'Executar', exact: true }).click()
      await expect(pane.locator('.prob-run-headline')).toContainText('O caso passou.', {
        timeout: 120_000,
      })
    }

    await solve('Dobro em JavaScript', 'JavaScript', 'function double(n) {\n  return n * 2\n}\n')
    // The runner's frame is sandboxed and sits in the host document, not in the page.
    const host = page.frames().find((frame) => frame.url().endsWith('/runner-host.html'))
    expect(host, 'the runner host document').toBeDefined()
    expect(await page.locator('iframe[sandbox]').count()).toBe(0)
    expect(await host?.locator('iframe[sandbox="allow-scripts"]').count()).toBe(1)

    await solve('Dobro em Python', 'Python', 'def double(n):\n    return n * 2\n')
    expect(app.violations).toEqual([])
  })

  test('a javascript: link in a lesson runs nothing when clicked, reading or writing', async ({
    app,
  }, testInfo) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    const course = 'courses/Links'
    await writeVaultFile(
      page,
      `${course}/course.md`,
      [
        '---',
        'type: course',
        'id: c-links',
        'title: "Links"',
        '---',
        'Um curso.',
        '',
        '- [[01-aula|Aula]]',
        '',
      ].join('\n'),
    )
    await writeVaultFile(
      page,
      `${course}/01-aula.md`,
      [
        '---',
        'type: lesson',
        'id: l-01',
        'course: c-links',
        'title: "Aula"',
        '---',
        'Antes [clique aqui](javascript:localStorage.jsLinkRan=1) depois.',
        '',
      ].join('\n'),
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    const ran = () => page.evaluate(() => localStorage.getItem('jsLinkRan'))
    const opened: string[] = []
    app.context.on('page', (other) => opened.push(other.url()))

    const tryLink = async (mode: 'Ler' | 'Escrever', scope: Locator) => {
      const before = app.violations.length
      const link = scope.getByText('clique aqui', { exact: true })
      await expect(link).toBeVisible()
      const href = await link.evaluate(
        (element) => element.closest('a')?.getAttribute('href') ?? null,
      )
      await link.click()
      await link.click({ modifiers: ['ControlOrMeta'] })
      await page.waitForTimeout(500)
      const violations = app.violations.slice(before).map((v) => `${v.directive} ${v.blocked}`)
      testInfo.annotations.push({
        type: `javascript: link (${mode})`,
        description: JSON.stringify({ href, violations, opened: [...opened] }),
      })
      expect(await ran(), mode).toBeNull()
    }

    await go(page, `#/${course}/01-aula`)
    const reading = page.getByRole('document', { name: 'Texto da aula Aula' })
    await tryLink('Ler', reading)

    await go(page, `#/${course}/01-aula?escrever`)
    const editor = page.getByRole('textbox', { name: /^Texto da nota/ })
    await expect(editor).toBeVisible()
    await tryLink('Escrever', editor)

    for (const other of app.context.pages()) {
      if (other === page || other.isClosed()) continue
      expect(
        await other.evaluate(() => localStorage.getItem('jsLinkRan')).catch(() => null),
      ).toBeNull()
    }
  })
})
