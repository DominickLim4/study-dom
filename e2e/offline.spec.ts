import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// The installed app with its service worker active, on the production build: it opens and works
// offline after one visit (W2), a part never downloaded says so in place and loads once the
// network is back, "Baixar tudo" makes drawings and Python work offline, clearing the app's cache
// keeps the vault, and a new version waits for "Atualizar", saves the open edit first and reloads
// every tab onto it (W1, W3).

const greeting = /^Bo(m dia|a tarde|a noite)\./
const NOT_DOWNLOADED = /ainda não foi baixada neste navegador/

async function press(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}

async function createVault(app: AppFixture, files: Record<string, string> = {}): Promise<void> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  if (Object.keys(files).length > 0) await app.open()
}

/** Waits until the service worker has installed (the shell is stored) and controls the page. */
async function workerInControl(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
    timeout: 30_000,
  })
}

/** Files of the app this page loaded that no cache of the worker holds yet. */
function notCachedYet(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const folder = new URL('./', document.baseURI).href
    const cached = new Set<string>()
    for (const name of await caches.keys()) {
      if (!name.startsWith('study-dom-app:')) continue
      for (const request of await (await caches.open(name)).keys()) cached.add(request.url)
    }
    return performance
      .getEntriesByType('resource')
      .map((entry) => entry.name.split(/[?#]/u)[0] ?? '')
      .filter((url) => url.startsWith(folder) && !url.endsWith('/sw.js') && !cached.has(url))
  })
}

/**
 * Takes the network away, or gives it back: the browser's offline mode (what the page sees, the
 * online and offline events) and the server itself. Firefox under Playwright keeps a service
 * worker's own requests online in offline mode; a server that answers nothing is offline for every
 * engine.
 */
async function setNetwork(app: AppFixture, online: boolean): Promise<void> {
  app.server.setReachable(online)
  await app.context.setOffline(!online)
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

function editor(page: Page): Locator {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

async function openNote(page: Page, path: string): Promise<void> {
  await go(page, `#/notes/${path.split('/').map(encodeURIComponent).join('/')}`)
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/u, '')
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(editor(page)).toBeVisible()
}

async function fileText(page: Page, path: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      const entry = Object.entries(await vaultFiles(page)).find(
        ([name]) => name.normalize('NFC') === path,
      )?.[1]
      return entry?.slice(entry.indexOf(' ') + 1)
    } catch (error) {
      if (attempt >= 5 || !/NotFoundError|NotReadableError/u.test(String(error))) throw error
      await page.waitForTimeout(100)
    }
  }
}

async function typeAtEnd(page: Page, text: string): Promise<void> {
  const last = editor(page).locator('p').last()
  await last.click()
  await page.keyboard.press('End')
  await page.keyboard.type(text)
}

async function openData(page: Page): Promise<void> {
  await go(page, '#/configuracoes/dados')
  await expect(page.getByRole('heading', { level: 1, name: 'Dados' })).toBeVisible()
  await expect(
    page.getByText('Ativo: o app abre sem rede, com o que já foi baixado.'),
  ).toBeVisible()
}

test.describe('offline', () => {
  test('after one visit the app opens offline, and notes and tasks work', async ({ app }) => {
    test.setTimeout(90_000)
    const { page } = app
    await createVault(app, { 'notes/Antes.md': 'Escrita com rede.\n' })
    await workerInControl(page)
    await openNote(page, 'notes/Antes.md')
    await expect(editor(page)).toContainText('Escrita com rede.')
    await expect.poll(() => notCachedYet(page), { timeout: 20_000 }).toEqual([])

    await setNetwork(app, false)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await openNote(page, 'notes/Antes.md')
    await expect(editor(page)).toContainText('Escrita com rede.')

    // A new note, written without network, survives a reload.
    await press(page, 'Mod+k')
    await page.keyboard.type('Sem rede')
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    const create = palette.getByRole('option', { name: 'Criar nota “Sem rede”' })
    await expect(create).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Sem rede' })).toBeVisible()
    await expect(editor(page)).toBeFocused()
    await page.keyboard.type('Escrita offline.')
    await expect.poll(() => fileText(page, 'notes/Sem rede.md')).toContain('Escrita offline.')

    // A task captured offline lands in today's note and in Tarefas.
    await page.getByRole('button', { name: 'Novo', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Tarefa', exact: true }).click()
    const field = page.getByRole('textbox', { name: 'Tarefa' })
    await field.fill('revisar sem rede')
    await field.press('Enter')
    await go(page, '#/tasks/proximas')
    await expect(page.getByRole('checkbox', { name: 'revisar sem rede' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await openNote(page, 'notes/Sem rede.md')
    await expect(editor(page)).toContainText('Escrita offline.')
    await go(page, '#/tasks/proximas')
    await expect(page.getByRole('checkbox', { name: 'revisar sem rede' })).toBeVisible()
  })

  test('a page loaded while the first worker installs comes under it, even if it arrives after the takeover', async ({
    app,
    browserName,
  }) => {
    // WebKit counts that page among the worker's (the takeover reached it while it was on its way),
    // yet the page is not under the worker and its requests skip it; asking again changes nothing
    // there. Only its next load is under the worker.
    test.skip(
      browserName === 'webkit',
      'WebKit keeps the page out of the worker until it loads again',
    )
    const { page, server, context } = app
    const folder = new URL(server.url).pathname
    // Only the installing worker asks for index.html by that name (the page asks for its folder):
    // holding it keeps the first install going while the page loads again.
    const install = server.hold(`${folder}index.html`)
    await app.open()
    await install.arrived
    const document = server.hold(folder)
    const loading = page.goto(server.url)
    await document.arrived
    install.release()
    // The worker installs and takes over the pages already running while the new one is on its
    // way, out of the takeover's reach.
    const watcher = await context.newPage()
    await watcher.goto(`${server.origin}/blank`)
    await expect
      .poll(() =>
        watcher.evaluate(
          async (url) =>
            (await navigator.serviceWorker.getRegistration(url))?.active?.state ?? null,
          server.url,
        ),
      )
      .toBe('activated')
    document.release()
    await loading
    await page.getByRole('heading', { level: 1 }).waitFor()
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
      timeout: 10_000,
    })
    // What it loaded before, and while, it came under the worker is stored too.
    await expect.poll(() => notCachedYet(page), { timeout: 20_000 }).toEqual([])
  })

  test('a file still on its way when the first worker takes the page over is stored too', async ({
    app,
  }) => {
    const { page, server } = app
    const folder = new URL(server.url).pathname
    // A file of the build the worker does not store when it installs (a font kept for later).
    const font = readdirSync(join('dist', 'assets')).find((name) =>
      /^fraunces-latin-opsz-normal-.+\.woff2$/u.test(name),
    )
    if (font === undefined) throw new Error('no Fraunces font in dist/assets')
    const install = server.hold(`${folder}index.html`)
    await app.open()
    await install.arrived
    const late = server.hold(`${folder}assets/${font}`)
    void page
      .evaluate(async (url) => {
        await (await fetch(url)).arrayBuffer()
      }, `assets/${font}`)
      .catch(() => undefined)
    await late.arrived
    install.release()
    await workerInControl(page)
    late.release()
    await expect.poll(() => notCachedYet(page), { timeout: 20_000 }).toEqual([])
  })

  test('clearing the app cache keeps the vault; offline, a part never downloaded says so and loads when the network is back', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await createVault(app, { 'notes/Guardada.md': 'Nada se perde.\n' })
    await workerInControl(page)
    await openNote(page, 'notes/Guardada.md')
    await expect.poll(() => notCachedYet(page), { timeout: 20_000 }).toEqual([])
    const before = await vaultFiles(page)

    await openData(page)
    await page.getByRole('button', { name: 'Mais opções do uso offline' }).click()
    await page.getByRole('menuitem', { name: 'Apagar o app guardado para uso offline' }).click()
    await expect(
      page.getByText('App guardado para uso offline apagado. Seus dados não foram alterados.'),
    ).toBeVisible()
    expect(await vaultFiles(page)).toEqual(before)

    // Only the shell is left: it is enough to open the app without network.
    await go(page, '#/')
    await setNetwork(app, false)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    expect(await vaultFiles(page)).toEqual(before)

    // The notes editor was cleared away: the notes area says why, in place.
    await page.getByRole('navigation').getByRole('link', { name: 'Notas' }).click()
    await expect(page.getByText('Não foi possível carregar o editor de notas.')).toBeVisible()
    await expect(page.getByText(NOT_DOWNLOADED)).toBeVisible()

    // Back online, it loads by itself.
    await setNetwork(app, true)
    await expect(page.getByText('Não foi possível carregar o editor de notas.')).toBeHidden({
      timeout: 20_000,
    })
    await openNote(page, 'notes/Guardada.md')
    await expect(editor(page)).toContainText('Nada se perde.')
  })

  test('"Baixar tudo" makes a drawing and a Python run work offline', async ({ app }) => {
    test.setTimeout(180_000)
    const { page } = app
    const drawing = JSON.stringify({
      type: 'excalidraw',
      version: 2,
      source: 'test',
      elements: [],
      appState: { viewBackgroundColor: '#ffffff' },
      files: {},
    })
    await createVault(app, { 'drawings/Mapa.excalidraw': drawing })
    await workerInControl(page)

    await openData(page)
    const download = page.getByRole('button', { name: /^Baixar tudo para uso offline/u })
    await expect(download).toBeVisible()
    await download.click()
    await expect(page.getByText('Tudo baixado.', { exact: true })).toBeVisible({ timeout: 90_000 })
    await expect(page.getByText('Tudo baixado: todas as partes funcionam sem rede.')).toBeVisible({
      timeout: 10_000,
    })

    await setNetwork(app, false)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await go(page, '#/desenhos/drawings/Mapa.excalidraw')
    await expect(page.locator('.drawing-canvas .excalidraw canvas.interactive')).toBeVisible({
      timeout: 20_000,
    })

    await page.getByRole('navigation').getByRole('link', { name: 'Problemas' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Problemas' })).toBeVisible()
    await page.getByRole('button', { name: 'Novo problema' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Novo problema' })
    await dialog.getByRole('textbox', { name: 'Título' }).fill('Dobro')
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await dialog.getByRole('radio', { name: 'Python' }).check()
    await dialog.getByRole('textbox', { name: 'Nome da função' }).fill('double')
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await dialog.getByRole('textbox', { name: 'Argumentos do caso 1' }).fill('21')
    await dialog.getByRole('textbox', { name: 'Resultado esperado do caso 1' }).fill('42')
    await dialog.getByRole('button', { name: 'Adicionar caso' }).click()
    await dialog.getByRole('textbox', { name: 'Argumentos do caso 2' }).fill('0')
    await dialog.getByRole('textbox', { name: 'Resultado esperado do caso 2' }).fill('0')
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await dialog.getByRole('button', { name: 'Criar problema' }).click()
    await expect(dialog).toBeHidden()
    const pane = page
      .locator('.prob-ws')
      .filter({ has: page.getByRole('heading', { name: 'Dobro' }) })
    await expect(pane.locator('.prob-case')).toHaveCount(2)
    await pane.locator('.cm-content').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText('def double(n):\n    return n * 2\n')
    await pane.getByRole('button', { name: 'Executar', exact: true }).click()
    await expect(pane.locator('.prob-run-headline')).toContainText('Todos os 2 casos passaram.', {
      timeout: 120_000,
    })
  })
})

test.describe('updates', () => {
  let nextBuild = ''

  test.beforeAll(({ browserName }, workerInfo) => {
    test.setTimeout(180_000)
    // The same app under another version: what a new deploy puts at the same address.
    nextBuild = join(
      workerInfo.project.outputDir,
      `dist-next-${browserName}-${String(workerInfo.workerIndex)}`,
    )
    // Node runs Vite's script directly: `npx` is `npx.cmd` on Windows, which execFileSync cannot start.
    execFileSync(
      process.execPath,
      [
        join('node_modules', 'vite', 'bin', 'vite.js'),
        'build',
        '--outDir',
        nextBuild,
        '--emptyOutDir',
        '--logLevel',
        'error',
      ],
      { env: { ...process.env, STUDY_DOM_VERSION: '9.9.9-next' }, stdio: 'pipe' },
    )
  })

  test('a new version waits for "Atualizar", saves the open edit and reloads every tab', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const { page } = app
    await createVault(app, { 'notes/Rascunho.md': 'Primeira linha.\n' })
    await workerInControl(page)
    const other = await app.newTab()
    await workerInControl(other)
    const entryOf = (tab: Page) =>
      tab.evaluate(() => document.querySelector('script[type="module"]')?.getAttribute('src'))
    const oldEntry = await entryOf(page)

    app.server.serve(nextBuild)
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())?.update()
    })
    for (const tab of [page, other]) {
      await expect(tab.locator('.app-update')).toContainText('Versão nova disponível.', {
        timeout: 30_000,
      })
    }
    // Nothing switched by itself: both tabs still run the version they opened with.
    expect(await entryOf(page)).toBe(oldEntry)
    expect(await entryOf(other)).toBe(oldEntry)

    await openNote(page, 'notes/Rascunho.md')
    await typeAtEnd(page, ' Antes de atualizar.')
    await page.locator('.app-update').getByRole('button', { name: 'Atualizar' }).click()

    for (const tab of [page, other]) {
      await expect
        .poll(() => entryOf(tab).catch(() => oldEntry), { timeout: 30_000 })
        .not.toBe(oldEntry)
      await expect(tab.getByRole('heading', { level: 1 })).toBeVisible()
      await go(tab, '#/configuracoes/sobre')
      await expect(tab.locator('.settings-figure')).toHaveText('9.9.9-next')
      await expect(tab.getByText('Esta é a versão mais recente que o app encontrou.')).toBeVisible()
    }
    expect(await fileText(page, 'notes/Rascunho.md')).toContain(
      'Primeira linha. Antes de atualizar.',
    )
  })
})
