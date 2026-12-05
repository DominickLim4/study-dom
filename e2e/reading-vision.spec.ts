import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { axeSource } from './app/axe'
import { expect, test, writeVaultFile, type AppFixture } from './app/fixtures'
import { settled } from './app/settled'

// Configurações › Acessibilidade › Leitura e visão in the built app: every choice survives a
// reload and is on <html> before the app draws anything; at 150% text with the WCAG 1.4.12 spacing
// nothing on the main screens is cut off or drawn over other text, at 1280 and at 390 wide;
// "Sempre reduzido" stops the flashcard's turn and the celebration's glow whatever the system says;
// celebrations can be turned off; contrast mode passes axe; the list of shortcuts has ⌘K or Ctrl+K.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const OTHER = 'web-bbbbbbbbbbbb'
const MIN = 60_000

function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
const today = localDate(new Date())

const files: Record<string, string> = {
  'notes/Grafos.md': [
    '---',
    'id: n-grafos',
    '---',
    '# Grafos',
    '',
    'Um grafo é um conjunto de vértices ligados por arestas. Ele modela redes de estradas, de amizades e de dependências entre tarefas, entre muitas outras coisas.',
    '',
    'Numa busca em largura, os vértices são visitados por camadas: primeiro os vizinhos da origem, depois os vizinhos deles, e assim por diante até esgotar o grafo.',
    '',
    '## Representação',
    '',
    '- Lista de adjacência',
    '- Matriz de adjacência',
    '',
    `- [ ] Implementar a busca em largura @due(${today})`,
    `- [ ] Revisar a busca em profundidade @due(${today})`,
    '',
  ].join('\n'),
  'problems/Ilhas/problem.md':
    '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\n---\n## Enunciado\n\nContar as ilhas de uma grade de terra e água.\n',
  'problems/Ilhas/tests.json': JSON.stringify({
    v: 1,
    entry: 'ilhas',
    cases: [{ id: 'c1', args: [[1]], expected: 1 }],
  }),
  'flashcards/Python/deck.md':
    '---\ntype: deck\nid: d-python\ntitle: "Python básico"\ncolor: blue\n---\n```card\nid: c-py-1\nfront: Como criar uma lista vazia?\nback: "Com colchetes vazios"\n```\n',
  'courses/grafos/course.md': [
    '---',
    'type: course',
    'id: c-grafos',
    'title: "Grafos e seus percursos mais comuns"',
    '---',
    'Um curso curto sobre grafos.',
    '',
    '## Fundamentos da representação de grafos',
    '',
    '- [[01-introducao|Introdução aos grafos e às suas representações]]',
    '- [[02-largura|Busca em largura]]',
    '',
  ].join('\n'),
  'courses/grafos/01-introducao.md': [
    '---',
    'type: lesson',
    'id: l-intro',
    'course: c-grafos',
    'title: "Introdução aos grafos e às suas representações"',
    '---',
    'Um grafo é um conjunto de vértices ligados por arestas. Ele modela redes de estradas, de amizades e de dependências entre tarefas.',
    '',
    '```js',
    "const vizinhos = { a: ['b', 'c'], b: ['a'], c: ['a'] }",
    '```',
    '',
    '```quiz',
    'id: q-intro',
    'question: Do que um grafo é feito?',
    'options: ["Só de vértices", "Vértices e arestas"]',
    'answer: 1',
    '```',
    '',
  ].join('\n'),
  'blog/Um ano de algoritmos.md':
    '---\ntype: post\ntitle: Um ano de algoritmos\ndate: 2026-11-20\ndraft: false\nlabels: ["grafos"]\n---\nO que aprendi estudando grafos durante um ano inteiro, um pouco por dia.\n',
}

async function createVault(app: AppFixture, withFiles = files): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(withFiles)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return page
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

async function openReading(page: Page): Promise<void> {
  await go(page, '#/configuracoes/acessibilidade')
  await expect(page.getByRole('heading', { level: 1, name: 'Acessibilidade' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Maior' })).toBeVisible()
}

function radio(page: Page, group: string, name: string) {
  return page.getByRole('radiogroup', { name: group }).getByRole('radio', { name })
}

async function textSize(page: Page, percent: number): Promise<void> {
  const value = page.locator('.reading-size-value')
  for (let guard = 0; guard < 8; guard++) {
    const now = Number((await value.textContent())?.replace('%', ''))
    if (now === percent) return
    await page.getByRole('button', { name: now < percent ? 'Maior' : 'Menor' }).click()
    await expect(value).not.toHaveText(`${String(now)}%`)
  }
  throw new Error(`could not reach ${String(percent)}%`)
}

/** What <html> carried when the app put its first element on the page, recorded on every load. */
async function recordFirstFrame(app: AppFixture): Promise<void> {
  await app.context.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const root = document.getElementById('root')
      if (root?.firstElementChild == null) return
      observer.disconnect()
      const html = document.documentElement
      const style = getComputedStyle(html)
      ;(window as unknown as { firstFrame: unknown }).firstFrame = {
        spacing: html.dataset['spacing'] ?? null,
        measure: html.dataset['measure'] ?? null,
        motion: html.dataset['motion'] ?? null,
        contrast: html.dataset['contrast'] ?? null,
        targets: html.dataset['targets'] ?? null,
        celebrations: html.dataset['celebrations'] ?? null,
        // Rounded: WebKit reports 20.799999px for 130% of 16.
        fontSize: Math.round(parseFloat(style.fontSize) * 100) / 100,
        measureProse: style.getPropertyValue('--measure-prose').trim(),
        controlHeight: style.getPropertyValue('--control-height').trim(),
        focusWidth: style.getPropertyValue('--focus-width').trim(),
        bodyLetterSpacing:
          Math.round(parseFloat(getComputedStyle(document.body).letterSpacing) * 100) / 100,
      }
    })
    observer.observe(document, { childList: true, subtree: true })
  })
}

/**
 * What a layout break looks like, as lines:
 * - text cut off: a line of text that reaches past the edge of a box that hides its overflow and
 *   cannot be scrolled (text in a pane that scrolls is reachable, and is not cut off); text cut
 *   with an ellipsis is reported too, unless its whole text is in a title on it (the status line);
 * - a field whose value is wider than the field;
 * - a pane that scrolls sideways, or the page itself wider than the window (the profile's year
 *   grid scrolls sideways by design: a two-dimensional grid, WCAG 1.4.10's exception);
 * - text drawn over other text.
 * Floating layers (dialogs, menus, tooltips) and positioned elements are left out of the overlap
 * check, and so are surfaces that draw their own text (the code editor, the drawing canvas) and
 * the decorative samples of Configurações.
 */
function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set<string>()
    const label = (element: Element) => {
      const classes = [...element.classList].slice(0, 2).join('.')
      return `${element.tagName.toLowerCase()}${classes === '' ? '' : `.${classes}`}`
    }
    const words = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)
    const exempt = (element: Element) =>
      element.closest(
        '.excalidraw, .cm-editor, pre, .ui-visually-hidden, [aria-hidden="true"], svg, [hidden], .theme-sample, .nav-sketch, .pf-grid-scroll',
      ) !== null
    const shown = (element: Element) => {
      const style = getComputedStyle(element)
      if (style.display === 'none' || style.visibility === 'hidden') return false
      if (style.clipPath.includes('inset(50%')) return false
      const box = element.getBoundingClientRect()
      return box.width > 2 && box.height > 2
    }
    const hides = (value: string) => value === 'hidden' || value === 'clip'
    const scrolls = (value: string) => value === 'auto' || value === 'scroll'

    const page = document.documentElement
    if (page.scrollWidth > page.clientWidth + 1)
      found.add(
        `page wider than the window: ${String(page.scrollWidth)} > ${String(page.clientWidth)}`,
      )

    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      if (exempt(element) || !shown(element)) continue
      const style = getComputedStyle(element)
      if (scrolls(style.overflowX) && element.scrollWidth > element.clientWidth + 1)
        found.add(
          `scrolls sideways: ${label(element)} “${words(element)}” (${String(element.scrollWidth)} > ${String(element.clientWidth)})`,
        )
      if (
        element instanceof HTMLInputElement &&
        element.type !== 'checkbox' &&
        element.type !== 'radio' &&
        element.value !== '' &&
        element.scrollWidth > element.clientWidth + 1
      )
        found.add(`field too narrow for its value: ${label(element)} “${element.value}”`)
    }

    interface Line {
      element: Element
      box: DOMRect
    }
    const lines: Line[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const parent = node.parentElement
      if (parent === null || (node.textContent ?? '').trim() === '') continue
      if (exempt(parent) || !shown(parent)) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        if (rect.width < 1 || rect.height < 1) continue
        // Up the boxes around it: the first that hides overflow on an axis, before any that
        // scrolls on that axis, decides whether this line is cut on that axis.
        let checkX = true
        let checkY = true
        let visible: DOMRect | null = rect
        for (let up: Element | null = parent; up !== null && up !== page; up = up.parentElement) {
          const style = getComputedStyle(up)
          const box = up.getBoundingClientRect()
          if (box.width < 4 || box.height < 4) {
            visible = null
            break
          }
          const cutX =
            checkX &&
            hides(style.overflowX) &&
            (rect.left < box.left - 1 || rect.right > box.right + 1)
          const cutY =
            checkY &&
            hides(style.overflowY) &&
            (rect.top < box.top - 1 || rect.bottom > box.bottom + 1)
          if (cutX || cutY) {
            const ellipsis = getComputedStyle(up).textOverflow === 'ellipsis'
            const titled = (up.closest('[title]')?.getAttribute('title') ?? '').includes(
              (node.textContent ?? '').trim(),
            )
            if (!(ellipsis && titled))
              found.add(
                `${ellipsis ? 'cut with …' : cutX ? 'cut off sideways' : 'cut off at the bottom'}: ${label(parent)} “${words(parent)}” in ${label(up)}`,
              )
            visible = null
            break
          }
          if (scrolls(style.overflowX)) checkX = false
          if (scrolls(style.overflowY)) checkY = false
          if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
            const left = Math.max(visible.left, box.left)
            const top = Math.max(visible.top, box.top)
            const right = Math.min(visible.right, box.right)
            const bottom = Math.min(visible.bottom, box.bottom)
            if (right - left <= 0 || bottom - top <= 0) {
              visible = null
              break
            }
            visible = new DOMRect(left, top, right - left, bottom - top)
          }
          if (style.position === 'fixed') break
        }
        if (visible === null) continue
        const floating = parent.closest(
          '[role="dialog"], [role="alertdialog"], [role="tooltip"], [role="menu"], [data-radix-popper-content-wrapper]',
        )
        let positioned = false
        for (
          let up: Element | null = parent;
          up !== null && up !== document.body;
          up = up.parentElement
        ) {
          const position = getComputedStyle(up).position
          if (position === 'absolute' || position === 'fixed' || position === 'sticky')
            positioned = true
        }
        if (floating === null && !positioned) lines.push({ element: parent, box: visible })
      }
    }
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const a = lines[i]
        const b = lines[j]
        if (a === undefined || b === undefined || a.element === b.element) continue
        if (a.element.contains(b.element) || b.element.contains(a.element)) continue
        const width = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left)
        const height = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
        // Glyph boxes of neighbouring lines touch by a pixel or two; text over text is more.
        if (width > 3 && height > 3)
          found.add(
            `text over text: ${label(a.element)} “${words(a.element)}” and ${label(b.element)} “${words(b.element)}”`,
          )
      }
    }
    return [...found]
  })
}

test.describe('Leitura e visão', () => {
  test('every choice survives a reload and is on the page before its first frame', async ({
    app,
  }) => {
    await app.page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
    await recordFirstFrame(app)
    const page = await createVault(app, {})
    await openReading(page)
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
    await expect(page.getByRole('button', { name: 'Restaurar padrões' })).toBeDisabled()

    await textSize(page, 130)
    await radio(page, 'Espaçamento', 'Máximo').click()
    await radio(page, 'Largura de leitura das notas', 'Estreita').click()
    await radio(page, 'Movimento', 'Sempre reduzido').click()
    await page.getByRole('switch', { name: 'Contraste reforçado' }).click()
    await page.getByRole('switch', { name: 'Alvos maiores' }).click()
    await page.getByRole('switch', { name: 'Comemorações e animações decorativas' }).click()
    // Applied once saved: the last choice on <html> means all of them are stored.
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-celebrations', 'off')
    await expect(html).toHaveAttribute('data-motion', 'reduce')

    await page.reload()
    const first = await page.waitForFunction(
      () => (window as unknown as { firstFrame?: unknown }).firstFrame,
    )
    expect(await first.jsonValue()).toEqual({
      spacing: 'max',
      measure: 'narrow',
      motion: 'reduce',
      contrast: 'more',
      targets: 'large',
      celebrations: 'off',
      fontSize: 20.8,
      measureProse: '28em',
      controlHeight: '44px',
      focusWidth: '3px',
      // 0.12 times the body's 15px at 130%: 19.5px.
      bodyLetterSpacing: 2.34,
    })
    await expect(page.getByRole('heading', { level: 1, name: 'Acessibilidade' })).toBeVisible()
    await expect(page.locator('.reading-size-value')).toHaveText('130%')
    await expect(radio(page, 'Espaçamento', 'Máximo')).toBeChecked()
    await expect(radio(page, 'Largura de leitura das notas', 'Estreita')).toBeChecked()
    await expect(radio(page, 'Movimento', 'Sempre reduzido')).toBeChecked()
    await expect(page.getByRole('switch', { name: 'Contraste reforçado' })).toBeChecked()
    await expect(page.getByRole('switch', { name: 'Alvos maiores' })).toBeChecked()
    await expect(
      page.getByRole('switch', { name: 'Comemorações e animações decorativas' }),
    ).not.toBeChecked()
    // Under contrast mode the theme's outlines are the reinforced ones.
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--control').trim(),
      ),
    ).toBe('#80807d')

    await page.getByRole('button', { name: 'Restaurar padrões' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'voltou ao padrão' })).toBeVisible()
    await expect(html).not.toHaveAttribute('data-spacing', /.+/)
    await expect(html).toHaveAttribute('data-motion', 'full')
    await page.reload()
    const plain = await page.waitForFunction(
      () => (window as unknown as { firstFrame?: unknown }).firstFrame,
    )
    expect(await plain.jsonValue()).toMatchObject({
      spacing: null,
      measure: null,
      motion: 'full',
      contrast: null,
      targets: null,
      celebrations: null,
      fontSize: 16,
      measureProse: '34em',
      focusWidth: '2px',
    })
  })

  test('at 150% and the WCAG spacing nothing on the main screens is cut off or overlaps', async ({
    app,
  }) => {
    test.setTimeout(180_000)
    const page = await createVault(app)
    await openReading(page)
    await textSize(page, 150)
    await radio(page, 'Espaçamento', 'Máximo').click()
    await expect(page.locator('html')).toHaveAttribute('data-spacing', 'max')

    const screens: { name: string; hash: string; ready: () => Promise<void> }[] = [
      {
        name: 'Início',
        hash: '#/',
        ready: () => expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible(),
      },
      {
        name: 'uma nota',
        hash: '#/notes/notes/Grafos.md',
        ready: () =>
          expect(page.getByRole('textbox', { name: /^Texto da nota Grafos/ })).toContainText(
            'busca em largura',
          ),
      },
      {
        name: 'Tarefas',
        hash: '#/tasks',
        ready: () => expect(page.getByText('Implementar a busca em largura').first()).toBeVisible(),
      },
      {
        name: 'um problema',
        hash: '#/problems/Ilhas',
        ready: () => expect(page.locator('.prob-ws').first()).toBeVisible(),
      },
      {
        name: 'uma aula na tela do curso',
        hash: '#/courses/grafos/01-introducao',
        ready: () =>
          expect(
            page.locator('.crs-act[data-kind="quiz"]').getByText('Do que um grafo é feito?'),
          ).toBeVisible({
            timeout: 15_000,
          }),
      },
      {
        name: 'uma aula no modo Escrever',
        hash: '#/courses/grafos/01-introducao?escrever',
        ready: async () => {
          await expect(page.getByRole('toolbar', { name: 'Formatação do texto' })).toBeVisible()
          await expect(
            page.locator('.crs-act[data-kind="quiz"]').getByText('Do que um grafo é feito?'),
          ).toBeVisible({ timeout: 15_000 })
        },
      },
      {
        name: 'a apresentação de um curso',
        hash: '#/courses/grafos',
        ready: () =>
          expect(
            page.getByRole('heading', { level: 1, name: 'Grafos e seus percursos mais comuns' }),
          ).toBeVisible(),
      },
      {
        name: 'Flashcards',
        hash: '#/flashcards',
        ready: () =>
          expect(page.getByRole('heading', { level: 1, name: 'Flashcards' })).toBeVisible(),
      },
      {
        name: 'Blog',
        hash: '#/blog',
        ready: () => expect(page.getByText('Um ano de algoritmos').first()).toBeVisible(),
      },
      {
        name: 'Perfil',
        hash: '#/perfil',
        ready: () => expect(page.getByRole('heading', { level: 1, name: 'Perfil' })).toBeVisible(),
      },
      {
        name: 'Configurações',
        hash: '#/configuracoes/acessibilidade',
        ready: () => expect(page.getByRole('button', { name: 'Maior' })).toBeVisible(),
      },
    ]

    const found: string[] = []
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 })
      for (const screen of screens) {
        await go(page, screen.hash)
        await screen.ready()
        // Fonts and panes settle; a pane opening beside a problem comes a moment later.
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(400)
        found.push(
          ...(await layoutProblems(page)).map((line) => `${String(width)} ${screen.name}: ${line}`),
        )
      }
    }
    expect(found).toEqual([])
  })

  test('"Sempre reduzido" stops the card from turning and the celebration from glowing', async ({
    app,
  }) => {
    const { page } = app
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await createVault(app, {
      'flashcards/Calmo/deck.md':
        '---\ntype: deck\nid: d-calmo\ntitle: "Calmo"\n---\n```card\nid: c-calmo\nfront: Frente calma\nback: Verso calmo\n```\n',
    })
    await expect(page.locator('.app-sidebar .pf-chip')).toHaveAttribute('data-level', '1')
    await openReading(page)
    await radio(page, 'Movimento', 'Sempre reduzido').click()
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce')

    await go(page, '#/flashcards')
    await page.getByRole('link', { name: /^Calmo/ }).click()
    await page.getByRole('button', { name: 'Estudar', exact: true }).click()
    const shown = page.locator('.dk-face:not([aria-hidden="true"])')
    await expect(shown).toContainText('Frente calma')
    await page.keyboard.press(' ')
    await expect(shown).toContainText('Verso calmo')
    const flip = page.locator('.dk-flip-study')
    await expect
      .poll(() =>
        flip.evaluate((element) => {
          const inner = element.querySelector('.dk-flip-inner')
          const [front] = Array.from(element.querySelectorAll('.dk-face'))
          if (inner === null || front === undefined) return null
          return {
            inner: getComputedStyle(inner).transform,
            frontOpacity: getComputedStyle(front).opacity,
          }
        }),
      )
      .toEqual({ inner: 'none', frontOpacity: '0' })
    await page.keyboard.press('Escape')

    // 100 minutes of focus from another device: level 2, said in the status line.
    await writeVaultFile(
      page,
      `.studydom/log/${OTHER}/${new Date().toISOString().slice(0, 7)}.jsonl`,
      `${JSON.stringify({
        v: 1,
        id: '01JC00000000000000000000F9',
        at: new Date(Date.now() - 5 * MIN).toISOString(),
        device: OTHER,
        type: 'focus',
        startedAt: new Date(Date.now() - 105 * MIN).toISOString(),
        durationMs: 100 * MIN,
      })}\n`,
    )
    await page.reload()
    await expect(page.locator('.app-announcement-line')).toContainText('Nível 2!', {
      timeout: 15_000,
    })
    const glow = page.locator('.app-sidebar .pf-chip-glow')
    await expect(glow).toHaveCount(1)
    await expect(glow).toHaveCSS('animation-name', 'none')
  })

  test('with celebrations off a new level is there, unsaid and without a glow', async ({ app }) => {
    const { page } = app
    await createVault(app, {})
    const chip = page.locator('.app-sidebar .pf-chip')
    await expect(chip).toHaveAttribute('data-level', '1')
    await openReading(page)
    await page.getByRole('switch', { name: 'Comemorações e animações decorativas' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-celebrations', 'off')
    await app.context.addInitScript(() => {
      const said: string[] = []
      ;(window as unknown as { said: string[] }).said = said
      new MutationObserver(() => {
        const line = document.querySelector('.app-announcement-line')
        const text = line?.textContent ?? ''
        if (text !== '' && said.at(-1) !== text) said.push(text)
      }).observe(document, { childList: true, subtree: true, characterData: true })
    })
    await writeVaultFile(
      page,
      `.studydom/log/${OTHER}/${new Date().toISOString().slice(0, 7)}.jsonl`,
      `${JSON.stringify({
        v: 1,
        id: '01JC00000000000000000000F8',
        at: new Date(Date.now() - 5 * MIN).toISOString(),
        device: OTHER,
        type: 'focus',
        startedAt: new Date(Date.now() - 105 * MIN).toISOString(),
        durationMs: 100 * MIN,
      })}\n`,
    )
    await page.reload()
    await expect(chip).toHaveAttribute('data-level', '2', { timeout: 15_000 })
    // The watcher compares and records right after it reads the level; give it the moment.
    await page.waitForTimeout(1500)
    const said = await page.evaluate(() => (window as unknown as { said: string[] }).said)
    expect(said.filter((line) => /Nível|Conquista/.test(line))).toEqual([])
    await expect(page.locator('.pf-chip-glow')).toHaveCount(0)
  })

  test('with larger targets the controls of a note and of Configurações are 44 by 44', async ({
    app,
  }) => {
    const page = await createVault(app)
    await openReading(page)
    await page.getByRole('switch', { name: 'Alvos maiores' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-targets', 'large')
    const small: string[] = []
    for (const hash of ['#/notes/notes/Grafos.md', '#/configuracoes/acessibilidade']) {
      await go(page, hash)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await page.waitForTimeout(400)
      small.push(
        ...(await page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              'button, [role="menuitem"], [role="treeitem"], .ui-segmented-item, a.app-nav-item',
            ),
          ]
            .filter((element) => element.closest('[aria-hidden="true"], .cm-editor') === null)
            .map((element) => ({ element, box: element.getBoundingClientRect() }))
            .filter(({ box }) => box.width > 0 && box.height > 0)
            .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
            .map(
              ({ element, box }) =>
                `${location.hash} ${element.className} “${(element.getAttribute('aria-label') ?? element.textContent).trim().slice(0, 30)}” ${String(Math.round(box.width))}×${String(Math.round(box.height))}`,
            ),
        )),
      )
    }
    expect(small).toEqual([])
  })

  test('contrast mode at 150% passes axe, outlines included, in a light and a dark theme', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const page = await createVault(app, {})
    await openReading(page)
    await textSize(page, 150)
    await page.getByRole('switch', { name: 'Contraste reforçado' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-contrast', 'more')
    const found: string[] = []
    for (const theme of ['light', 'madrugada']) {
      await go(page, '#/configuracoes/aparencia')
      await page
        .getByRole('radiogroup', { name: 'Tema', exact: true })
        .getByRole('radio', { name: theme === 'light' ? 'Papel' : 'Madrugada' })
        .click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await openReading(page)
      // Measured once the screen has finished coming in and the theme's colours have finished
      // changing: axe reads colours through the opacity and the colour of the moment.
      await settled(page)
      // The axe that reads ARIA references from attributes only: the stock one crashes Firefox.
      const results = await new AxeBuilder({ page, axeSource })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      found.push(
        ...results.violations.flatMap((violation) =>
          violation.nodes.map((node) => `${theme} ${violation.id}: ${node.target.join(' ')}`),
        ),
      )
      // Non-text contrast, as far as a script can tell: every outlined control on this screen
      // draws its edge at 3:1 or more against the ground it sits on.
      const weak = await page.evaluate(() => {
        const parse = (value: string) =>
          (/rgba?\(([^)]+)\)/.exec(value)?.[1] ?? '').split(/[\s,/]+/).map(Number)
        const lum = ([r = 0, g = 0, b = 0]: number[]) => {
          const c = [r, g, b].map((v) => {
            const s = v / 255
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
          })
          return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0)
        }
        const ratio = (a: number[], b: number[]) => {
          const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
          return (hi + 0.05) / (lo + 0.05)
        }
        const ground = (element: Element): number[] => {
          for (let up = element.parentElement; up !== null; up = up.parentElement) {
            const fill = parse(getComputedStyle(up).backgroundColor)
            if (fill.length >= 3 && (fill[3] ?? 1) > 0) return fill
          }
          return [255, 255, 255]
        }
        const out: string[] = []
        for (const control of document.querySelectorAll<HTMLElement>(
          '.ui-button[data-variant="secondary"], .ui-input, .ui-switch-track',
        )) {
          const style = getComputedStyle(control)
          if (style.borderTopStyle === 'none' || parseFloat(style.borderTopWidth) === 0) continue
          const edge = parse(style.borderTopColor)
          const value = ratio(edge, ground(control))
          if (value < 3) out.push(`${control.className}: ${value.toFixed(2)}`)
        }
        return out
      })
      found.push(...weak.map((line) => `${theme} outline: ${line}`))
    }
    expect(found).toEqual([])
  })

  test('the list of shortcuts opens from Configurações and from the palette, and filters', async ({
    app,
  }) => {
    const page = await createVault(app, {})
    const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
    const apple = announced?.startsWith('Meta') === true
    await openReading(page)
    // By keyboard: WebKit does not focus a button that is clicked.
    await page.getByRole('button', { name: 'Ver atalhos' }).focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Atalhos de teclado' })
    await expect(dialog).toBeVisible()
    const palette = dialog.getByRole('listitem').filter({ hasText: 'Abrir a paleta de comandos' })
    await expect(palette).toContainText(apple ? '⌘K' : 'Ctrl+K')
    await dialog.getByRole('searchbox', { name: 'Procurar atalho' }).fill('paleta')
    await expect(dialog.getByRole('listitem')).toHaveCount(1)
    await expect(dialog.getByRole('status')).toHaveText('1 atalho')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Ver atalhos' })).toBeFocused()

    await page.keyboard.press(apple ? 'Meta+K' : 'Control+K')
    await page.keyboard.type('atalhos de teclado')
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('searchbox', { name: 'Procurar atalho' })).toHaveValue('')
  })
})
