import type { Locator, Page } from '@playwright/test'
import {
  expect,
  removeVaultFile,
  test,
  vaultFiles,
  writeVaultFile,
  type AppFixture,
} from './app/fixtures'

// The attention mode in the built app: turned on from Configurações, the button in the top bar,
// Tela enxuta and how turning it off restores the layout, news held until a break (errors never),
// the focus timer's short blocks and counting up, the next step ticking a task in its file, and
// the prompts on coming back or after a long idle, on a clock the test moves. Nothing is sent
// anywhere: every request stays on the app's own address.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DEVICE = 'web-aaaaaaaaaaaa'
const MIN = 60_000

function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
const today = localDate(new Date())

function outsideRequests(app: AppFixture): string[] {
  const outside: string[] = []
  app.context.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('data:') || url.startsWith('blob:')) return
    if (new URL(url).origin !== app.server.origin) outside.push(url)
  })
  return outside
}

async function press(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}

/** Creates a vault with these files (written behind the app's back) and reloads. */
async function vaultWith(app: AppFixture, files: Record<string, string>): Promise<void> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Criar vault' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

function noteHash(path: string): string {
  return `#/notes/${path.split('/').map(encodeURIComponent).join('/')}`
}

function pane(page: Page, index: number, count: number): Locator {
  return page.getByRole('region', {
    name: new RegExp(`^Painel ${String(index)} de ${String(count)}:`),
  })
}

function editorIn(scope: Page | Locator): Locator {
  return scope.getByRole('textbox', { name: /^Texto da nota/ })
}

function attentionButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Atenção', exact: true })
}

function statusLine(page: Page): Locator {
  return page.locator('.app-topbar .app-announcement-line')
}

/** Runs a palette command by its title. */
async function command(page: Page, title: string): Promise<void> {
  await press(page, 'Mod+k')
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await expect(palette).toBeVisible()
  await page.keyboard.type(`>${title}`)
  await expect(palette.getByRole('option', { name: title, exact: true })).toBeVisible()
  await palette.getByRole('option', { name: title, exact: true }).click()
  await expect(palette).toBeHidden()
}

/** Opens a note in a pane beside the focused one, from the palette (Shift+Enter). */
async function openBeside(page: Page, title: string): Promise<void> {
  await press(page, 'Mod+k')
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await page.keyboard.type(title)
  await expect(
    palette.getByRole('option', { name: new RegExp(`^${title}`) }).first(),
  ).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Shift+Enter')
  await expect(palette).toBeHidden()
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

const ON = {
  shown: true,
  on: true,
  lean: true,
  time: true,
  step: true,
  resume: true,
  resumeMinutes: 5,
  nudge: false,
  nudgeMinutes: 10,
}

/** The values of the device store whose keys match. */
async function readDeviceStore(page: Page, keys: RegExp): Promise<unknown[]> {
  return page.evaluate(async (pattern) => {
    const match = new RegExp(pattern, 'u')
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('study-dom-local')
      request.onsuccess = () => {
        resolve(request.result)
      }
      request.onerror = () => {
        reject(new Error('no device store'))
      }
    })
    const store = db.transaction('values').objectStore('values')
    const [names, values] = await Promise.all(
      [store.getAllKeys(), store.getAll()].map(
        (request) =>
          new Promise<unknown[]>((resolve) => {
            request.onsuccess = () => {
              resolve(request.result as unknown[])
            }
          }),
      ),
    )
    db.close()
    return (names ?? []).flatMap((name, at) => (match.test(String(name)) ? [values?.[at]] : []))
  }, keys.source)
}

/** The attention mode on (as Configurações would leave it), then a reload. */
async function modeOn(page: Page, extra: Record<string, unknown> = {}): Promise<void> {
  await writeDeviceStore(page, { attention: { ...ON, ...extra } })
  await page.reload()
  await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'true')
}

async function fileText(page: Page, path: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      const files = Object.entries(await vaultFiles(page))
      const entry = files.find(([name]) => name.normalize('NFC') === path)?.[1]
      return entry?.slice(entry.indexOf(' ') + 1)
    } catch (error) {
      if (attempt >= 5 || !/NotFoundError|NotReadableError/.test(String(error))) throw error
      await page.waitForTimeout(100)
    }
  }
}

/** The page hidden (another tab, another window) or shown again, as the browser would say it. */
async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { value, configurable: true })
    Object.defineProperty(document, 'hidden', { value: value === 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)
}

test.describe('the attention mode', () => {
  test('turned on from Configurações, keeps the screen quiet and restores it when turned off', async ({
    app,
  }) => {
    const outside = outsideRequests(app)
    const { page } = app
    await vaultWith(app, {
      'notes/Grafos.md': 'Vértices e arestas.\n',
      'notes/Heaps.md': 'Árvore quase completa. Ver [[Grafos]].\n',
      'notes/Plano.md': `- [ ] Ler o capítulo 3 @due(${today})\n- [ ] Revisar heaps @due(${today})\n`,
    })

    // Off by default: no button until Configurações › Acessibilidade shows it.
    await expect(attentionButton(page)).toHaveCount(0)
    await go(page, '#/configuracoes/acessibilidade')
    await expect(page.getByRole('heading', { level: 1, name: 'Acessibilidade' })).toBeVisible()
    const shown = page.getByRole('switch', { name: 'Mostrar o botão Atenção na barra superior' })
    await expect(shown).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByRole('switch', { name: 'Lembrete gentil' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await shown.click()
    await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'false')

    // A note with its backlinks beside it, then two panes (too narrow for the backlinks column),
    // and the sidebar with its count of today's tasks.
    const backlinks = page.getByRole('complementary', { name: /^Backlinks/ })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toBeVisible()
    await expect(backlinks).toBeVisible()
    await openBeside(page, 'Heaps')
    await expect(pane(page, 1, 2)).toBeVisible()
    await expect(pane(page, 2, 2)).toBeVisible()
    const shell = page.locator('.app-shell')
    await expect(shell).toHaveAttribute('data-sidebar', 'expanded')
    await expect(page.getByRole('link', { name: 'Tarefas, 2 tarefas para hoje' })).toBeVisible()

    await attentionButton(page).click()
    await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'true')
    await expect(shell).toHaveAttribute('data-sidebar', 'collapsed')
    await expect(pane(page, 1, 2)).toBeHidden()
    await expect(pane(page, 2, 2)).toBeVisible()
    // Heaps fills the sheet now, wide enough for the column: the backlinks are closed.
    await expect(pane(page, 2, 2).getByRole('button', { name: /^Mostrar backlinks/ })).toBeVisible()
    await expect(backlinks).toHaveCount(0)
    await expect(page.locator('.app-nav-count:not(.pf-chip-level)')).toHaveCount(0)
    await expect(page.locator('.pf-chip-level')).toBeHidden()

    // News that is not an error waits for the break; an error never waits (T2).
    await press(page, 'Mod+s')
    await page.waitForTimeout(300)
    await expect(statusLine(page)).not.toContainText('Tudo salvo.')
    await go(page, '#/tasks/hoje')
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible()
    await removeVaultFile(page, 'notes/Plano.md')
    await page.getByRole('checkbox', { name: 'Revisar heaps', exact: true }).click()
    await expect(statusLine(page)).toContainText('A nota Plano não existe mais')

    // Off: the held news comes out once, and the layout is back as it was (T1).
    await attentionButton(page).click()
    await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'false')
    // After the error's own time on the line.
    await expect(statusLine(page)).toContainText(
      /Enquanto você focava: (Tudo salvo\.|\d+ avisos\.)/u,
      { timeout: 15_000 },
    )
    await expect(shell).toHaveAttribute('data-sidebar', 'expanded')
    await go(page, noteHash('notes/Heaps.md'))
    await expect(pane(page, 1, 2)).toBeVisible()
    await expect(pane(page, 2, 2)).toBeVisible()
    // The backlinks are open again: maximized by hand, the pane shows the column.
    await pane(page, 2, 2).getByRole('button', { name: 'Maximizar painel' }).click()
    await expect(backlinks).toBeVisible()
    await pane(page, 2, 2).getByRole('button', { name: 'Restaurar painéis' }).click()
    await expect(pane(page, 1, 2)).toBeVisible()

    // A change made during the mode is kept: the sidebar was collapsed before, shown during.
    await press(page, 'Mod+b')
    await expect(shell).toHaveAttribute('data-sidebar', 'collapsed')
    await attentionButton(page).click()
    await expect(pane(page, 1, 2)).toBeHidden()
    await press(page, 'Mod+b')
    await expect(shell).toHaveAttribute('data-sidebar', 'expanded')
    await attentionButton(page).click()
    await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'false')
    await expect(pane(page, 1, 2)).toBeVisible()
    await page.waitForTimeout(300)
    await expect(shell).toHaveAttribute('data-sidebar', 'expanded')

    // The palette turns it on and off as well, and the choice survives a reload.
    await command(page, 'Ligar o modo Atenção')
    await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'true')
    await command(page, 'Desligar o modo Atenção')
    await expect(attentionButton(page)).toHaveAttribute('aria-pressed', 'false')
    await expect(pane(page, 1, 2)).toBeVisible()
    expect(outside).toEqual([])
  })

  test('the focus timer takes 10 min blocks and counts up, with the time bar', async ({ app }) => {
    const { page } = app
    await vaultWith(app, { 'notes/Grafos.md': 'Vértices e arestas.\n' })
    await modeOn(page)
    const trigger = page.locator('.focus-trigger')
    const panel = page.getByRole('dialog', { name: 'Sessão de foco' })

    await trigger.click()
    await panel.getByRole('button', { name: '10 min' }).click()
    await expect(trigger).toHaveAttribute('aria-label', /Foco: faltam (10:00|09:\d\d)/u)
    await expect(page.locator('.att-time-fill')).toBeVisible()
    await expect(page.locator('.att-time-words')).toHaveText(/faltam 10 min/u)
    await trigger.click()
    await panel.getByRole('button', { name: 'Encerrar' }).click()
    await expect(trigger).toHaveAttribute('aria-label', 'Foco: iniciar uma sessão')

    // Counting up: no planned end; stopped after 12 minutes, it records 12 and suggests a break.
    // (The panel stays open after Encerrar, showing the lengths again.)
    await expect(panel.getByRole('button', { name: '15 min' })).toBeVisible()
    await panel.getByRole('button', { name: 'Contar para cima' }).click()
    await expect(trigger).toHaveAttribute('aria-label', /Foco: 00:0\d contados/u)
    const files = await vaultFiles(page)
    const record = files['.studydom/vault.json'] ?? ''
    const vaultId = (JSON.parse(record.slice(record.indexOf(' ') + 1)) as { vaultId: string })
      .vaultId
    await writeDeviceStore(page, {
      'device-id': DEVICE,
      [`focus-session:${vaultId}`]: {
        v: 1,
        id: '01JC0000000000000000000009',
        device: DEVICE,
        startedAt: new Date(Date.now() - 12 * MIN - 5000).toISOString(),
        plannedMs: 240 * MIN,
        pauses: [],
        countUp: true,
      },
    })
    await page.reload()
    await expect(trigger).toHaveAttribute('aria-label', /Foco: 12:\d\d contados/u)
    await expect(page.locator('.att-time-words')).toHaveText('12 min contados')
    await trigger.click()
    await panel.getByRole('button', { name: 'Encerrar' }).click()
    await expect(statusLine(page)).toContainText(
      'Sessão de foco encerrada: 12 min registrados. Uma pausa de uns 2 min cai bem.',
    )
    await expect
      .poll(async () => {
        const all = await vaultFiles(page)
        return Object.entries(all)
          .filter(([path]) => path.startsWith('.studydom/log/'))
          .map(([, text]) => text)
          .join('\n')
      })
      .toMatch(/"type":"focus".*"durationMs":7[2-9]\d{4}/u)
  })

  test('a step taken from a task, broken into parts, ticks the task in its file', async ({
    app,
  }) => {
    const { page } = app
    await vaultWith(app, {
      'notes/Plano.md': `# Plano\n\n- [ ] Ler o capítulo 3 @due(${today})\n- [ ] Outra coisa\n`,
    })
    await modeOn(page)
    const row = page.getByRole('region', { name: 'Próximo passo' })
    await expect(row).toContainText('Qual é o próximo passo?')

    // The palette's command opens the picker; today's task is offered, the other found by search.
    await command(page, 'Definir o próximo passo')
    const picker = page.getByRole('dialog', { name: 'Próximo passo' })
    await expect(picker.getByRole('textbox', { name: 'Passo' })).toBeFocused()
    await expect(picker.getByRole('button', { name: /Ler o capítulo 3/ })).toBeVisible()
    await expect(picker.getByRole('button', { name: /Outra coisa/ })).toHaveCount(0)
    await picker.getByRole('button', { name: /Ler o capítulo 3/ }).click()
    await expect(row).toContainText('Ler o capítulo 3')

    await row.getByRole('button', { name: 'Quebrar em passos' }).click()
    const parts = page.getByRole('dialog', { name: 'Quebrar em passos' })
    await parts
      .getByRole('textbox', { name: 'Um passo por linha' })
      .fill('Abrir o livro\nLer\nResumir')
    await parts.getByRole('button', { name: 'Guardar passos' }).click()
    await expect(row).toContainText('1 de 3')
    await expect(row).toContainText('Abrir o livro')
    await row.getByRole('button', { name: 'Feito' }).click()
    await expect(row).toContainText('2 de 3')
    // Kept on the device (not in the vault): it is there after a reload.
    await expect
      .poll(async () => JSON.stringify(await readDeviceStore(page, /^attention-step:/u)))
      .toContain('"at":1')
    expect(JSON.stringify(await vaultFiles(page))).not.toContain('Abrir o livro')
    await page.reload()
    await expect(row).toContainText('2 de 3')
    await row.getByRole('button', { name: 'Feito' }).click()
    await row.getByRole('button', { name: 'Feito' }).click()

    // The last part done: the task is ticked through the tasks' own path, and the next is asked.
    await expect(row).toContainText('Qual é o próximo passo?')
    await expect(row.getByRole('button', { name: 'Escolher o passo' })).toBeFocused()
    await expect
      .poll(() => fileText(page, 'notes/Plano.md'))
      .toMatch(/- \[x\] Ler o capítulo 3 .*\n- \[ \] Outra coisa\n$/u)

    // A typed step: "Feito" just clears it.
    await row.getByRole('button', { name: 'Escolher o passo' }).click()
    await page.keyboard.type('Rever as anotações')
    await page.keyboard.press('Enter')
    await expect(row).toContainText('Rever as anotações')
    await row.getByRole('button', { name: 'Feito' }).click()
    await expect(row).toContainText('Qual é o próximo passo?')
  })

  test('coming back after five minutes away says where you were, once, never while typing', async ({
    app,
  }) => {
    const { page } = app
    await page.clock.install()
    await vaultWith(app, { 'notes/Grafos.md': 'Vértices e arestas.\n' })
    await modeOn(page)
    await go(page, noteHash('notes/Grafos.md'))
    const editor = editorIn(page)
    await editor.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Ciclos.')
    const banner = page.getByRole('status', { name: 'Onde você estava' })

    // Away for two minutes: nothing.
    await setVisibility(page, 'hidden')
    await page.clock.fastForward('02:00')
    await setVisibility(page, 'visible')
    await expect(banner).toHaveCount(0)

    // Away for six: told once, quietly; the editor keeps the keyboard.
    await setVisibility(page, 'hidden')
    await page.clock.fastForward('06:00')
    await setVisibility(page, 'visible')
    await expect(banner).toBeVisible()
    await expect(banner).toContainText('Você esteve fora por 6 min.')
    await expect(banner).toContainText('Aberto: Grafos')
    await expect(banner).toContainText('Sem passo definido.')
    await expect(editor).toBeFocused()
    await banner.getByRole('button', { name: 'Continuar' }).click()
    await expect(banner).toHaveCount(0)
    await expect(editor).toBeFocused()
    await page.keyboard.type(' Fim.')
    await expect(editor).toContainText('Ciclos. Fim.')

    // The same absence is never told again.
    await setVisibility(page, 'visible')
    await expect(banner).toHaveCount(0)

    // Six minutes idle, back by typing: the person knows where they are; nothing shows.
    await page.clock.fastForward('06:00')
    await page.keyboard.type(' Mais.')
    await page.waitForTimeout(300)
    await expect(banner).toHaveCount(0)
  })

  test('the gentle reminder is off by default, and asks once per idle stretch when on', async ({
    app,
  }) => {
    const { page } = app
    await page.clock.install()
    await vaultWith(app, { 'notes/Grafos.md': 'Vértices e arestas.\n' })
    await writeDeviceStore(page, {
      attention: ON,
    })
    await page.reload()
    // A step, so there is something to ask about.
    const row = page.getByRole('region', { name: 'Próximo passo' })
    await row.getByRole('button', { name: 'Escolher o passo' }).click()
    await page.keyboard.type('Rever grafos')
    await page.keyboard.press('Enter')
    await expect(row).toContainText('Rever grafos')
    const nudge = page.getByRole('status', { name: 'Lembrete' })

    await page.clock.fastForward('11:00')
    await page.clock.fastForward('00:20')
    await expect(nudge).toHaveCount(0)

    await go(page, '#/configuracoes/acessibilidade')
    // Back from eleven idle minutes: "Onde eu estava" says so first; closing it is an input too.
    await page.getByRole('switch', { name: 'Lembrete gentil' }).click()
    const banner = page.getByRole('status', { name: 'Onde você estava' })
    await expect(banner).toBeVisible()
    await banner.getByRole('button', { name: 'Fechar' }).click()
    await expect(page.getByRole('switch', { name: 'Lembrete gentil' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await page.clock.fastForward('10:30')
    await expect(nudge).toBeVisible()
    await expect(nudge).toContainText('Ainda em Rever grafos?')
    // It goes by itself after 20 s, and the same idle stretch is not asked about again.
    await page.clock.fastForward('00:25')
    await expect(nudge).toHaveCount(0)
    await page.clock.fastForward('10:30')
    await page.clock.fastForward('00:20')
    await expect(nudge).toHaveCount(0)
  })

  test('works with the menu bar, and folds into the top bar on narrow windows and the phone', async ({
    app,
  }) => {
    const { page } = app
    await vaultWith(app, { 'notes/Grafos.md': 'Vértices e arestas.\n' })
    await writeDeviceStore(page, { 'nav-mode': 'menubar', attention: { ...ON, on: false } })
    await page.reload()
    const bar = page.getByRole('menubar', { name: 'Áreas' })
    await expect(bar).toBeVisible()
    await attentionButton(page).click()
    await expect(bar).toBeHidden()
    await command(page, 'Mostrar a barra de menus')
    await expect(bar).toBeVisible()
    await attentionButton(page).click()
    await expect(bar).toBeVisible()
    // Hidden by the mode and left hidden: turning it off brings it back.
    await attentionButton(page).click()
    await expect(bar).toBeHidden()
    await attentionButton(page).click()
    await expect(bar).toBeVisible()

    // Narrower windows fold its label (the name stays the button's); nothing overflows the bar.
    for (const width of [1024, 390]) {
      await page.setViewportSize({ width, height: 800 })
      await expect(attentionButton(page)).toBeVisible()
      await expect(page.locator('.app-attention-label')).toHaveCSS('position', 'absolute')
      const overflow = await page
        .locator('.app-topbar')
        .evaluate((bar) => bar.scrollWidth - bar.clientWidth)
      expect(overflow).toBeLessThanOrEqual(0)
    }
    // On the phone the step row wraps instead of running off the screen.
    await attentionButton(page).click()
    const row = page.getByRole('region', { name: 'Próximo passo' })
    await expect(row).toBeVisible()
    expect(await row.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    await row.getByRole('button', { name: 'Escolher o passo' }).click()
    await page.keyboard.type('Rever a definição de grafo e escrever um exemplo pequeno')
    await page.keyboard.press('Enter')
    await expect(row).toContainText('Rever a definição')
    expect(await row.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
  })
})
