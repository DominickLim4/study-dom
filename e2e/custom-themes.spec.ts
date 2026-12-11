import type { Page } from '@playwright/test'
import {
  expect,
  readDeviceValue,
  test,
  vaultFiles,
  writeVaultFile,
  type AppFixture,
} from './app/fixtures'

// Themes the person creates, on the built app: created in Configurações › Aparência with a colour
// the creator has to adjust (it says so, offers the adjusted one, and saves only a theme that
// reads), applied, back from the first frame after a reload (no other theme shows on the way, and
// no face of a created theme is part of the first load), duplicated, removed (the app falls back to
// the light theme), and a created theme this device remembers but the vault no longer has.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const FACE_FILES =
  /nunito|quicksand|fredoka|comfortaa|cormorant|playfair|eb-garamond|dm-serif|caveat/u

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

async function faceFilesFetched(page: Page): Promise<string[]> {
  return page.evaluate(
    (pattern) =>
      performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((url) => new RegExp(pattern, 'u').test(url)),
    FACE_FILES.source,
  )
}

/** The created themes as the vault's settings file holds them. */
async function storedThemes(page: Page): Promise<{ id: string; name: string; accent: string }[]> {
  const files = await vaultFiles(page)
  // Each file as '<last modified> <text>'.
  const entry = files['.studydom/settings.json']
  if (entry === undefined) return []
  const parsed = JSON.parse(entry.slice(entry.indexOf(' ') + 1)) as {
    themes?: { items?: unknown[] }
  }
  return (parsed.themes?.items ?? []) as { id: string; name: string; accent: string }[]
}

/** WCAG contrast of two '#rrggbb' colours, in the page (the same formula the app uses). */
async function contrastOf(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(
    ([x, y]) => {
      const lum = (hex: string) => {
        const channel = (i: number) => {
          const value = parseInt(hex.slice(i, i + 2), 16) / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        }
        return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
      }
      const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p) as [number, number]
      return (hi + 0.05) / (lo + 0.05)
    },
    [a, b] as const,
  )
}

test.describe('created themes', () => {
  test('a theme is created with an adjusted accent, applied, kept across a reload from the first frame, duplicated and removed', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const page = await createVault(app)
    // The first load fetched none of the faces a created theme may use.
    expect(await faceFilesFetched(page)).toEqual([])

    await go(page, '#/configuracoes/aparencia')
    await page.getByRole('button', { name: 'Criar tema' }).click()
    const dialog = page.getByRole('dialog', { name: 'Criar tema' })
    await expect(dialog).toBeVisible()
    // The name is where the keyboard starts.
    await expect(dialog.getByRole('textbox', { name: 'Nome' })).toBeFocused()
    await page.keyboard.type('Chá da tarde')

    await dialog
      .getByRole('radiogroup', { name: 'Cor do papel: sugestões' })
      .getByRole('radio', { name: 'Rosado' })
      .click()
    // A pale pink would not read on the paper: the creator says so and offers the adjusted one.
    const accentCode = dialog.getByRole('textbox', { name: 'Cor de destaque: código da cor' })
    await accentCode.fill('#f4b6c8')
    const notice = dialog.getByRole('status').filter({ hasText: 'Cor ajustada para ler bem' })
    await expect(notice).toContainText('abaixo do mínimo de 4,5:1')
    await notice.getByRole('button', { name: 'Usar a cor ajustada' }).click()
    await expect(notice).toHaveCount(0)
    const adjusted = await accentCode.inputValue()
    expect(adjusted).toMatch(/^#[0-9a-f]{6}$/u)
    expect(adjusted).not.toBe('#f4b6c8')

    await dialog.getByRole('button', { name: /^Caderno:/u }).click()
    await expect(dialog.getByRole('button', { name: /^Caderno:/u })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(dialog.getByRole('combobox', { name: 'Títulos' })).toHaveValue('caveat')
    await expect(dialog.getByRole('region', { name: 'Contraste' })).toContainText('Texto')

    await dialog.getByRole('button', { name: 'Salvar e usar' }).click()
    await expect(dialog).toHaveCount(0)
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-theme', /^custom-/u)
    await expect(html).toHaveAttribute('data-title-face', 'caveat')
    await expect(html).toHaveAttribute('data-ui-face', 'nunito')
    await expect(
      page
        .getByRole('radiogroup', { name: 'Tema', exact: true })
        .getByRole('radio', { name: 'Chá da tarde', exact: true }),
    ).toBeChecked()

    // What was saved is what reads: the adjusted accent, at 4.5:1 or more on the sheet.
    const [stored] = await storedThemes(page)
    expect(stored?.name).toBe('Chá da tarde')
    expect(stored?.accent).toBe(adjusted)
    const key = `custom-${stored?.id ?? ''}`
    await expect(html).toHaveAttribute('data-theme', key)
    const tokens = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return {
        accent: style.getPropertyValue('--accent').trim(),
        sheet: style.getPropertyValue('--sheet').trim(),
        text: style.getPropertyValue('--text').trim(),
      }
    })
    expect(tokens.accent).toBe(adjusted)
    expect(await contrastOf(page, tokens.accent, tokens.sheet)).toBeGreaterThanOrEqual(4.5)
    expect(await contrastOf(page, tokens.text, tokens.sheet)).toBeGreaterThanOrEqual(4.5)

    // Reloaded: the created theme is on <html> before anything is drawn, and nothing else was
    // on the way.
    await page.addInitScript(() => {
      const seen: { theme: string | null; drawn: boolean }[] = []
      ;(window as unknown as { __themes: typeof seen }).__themes = seen
      new MutationObserver(() => {
        const root = document.documentElement
        const last = seen.at(-1)?.theme
        const theme = root.getAttribute('data-theme')
        if (theme !== last) {
          seen.push({ theme, drawn: (document.getElementById('root')?.childElementCount ?? 0) > 0 })
        }
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme'] })
    })
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(html).toHaveAttribute('data-theme', key)
    const seen = await page.evaluate(
      () =>
        (window as unknown as { __themes: { theme: string | null; drawn: boolean }[] }).__themes,
    )
    // (Before the device's preferences are read, <html> may hold the default for a moment, with
    // nothing drawn yet.)
    expect(seen.at(-1)).toEqual({ theme: key, drawn: false })
    expect(seen.filter((entry) => entry.drawn)).toEqual([])

    // Duplicated from the list: a new theme with the same colours.
    await go(page, '#/configuracoes/aparencia')
    await page.getByRole('button', { name: 'Mais ações de Chá da tarde' }).click()
    await page.getByRole('menuitem', { name: 'Duplicar' }).click()
    const copy = page.getByRole('dialog', { name: 'Criar tema' })
    await expect(copy.getByRole('textbox', { name: 'Nome' })).toHaveValue('Chá da tarde (cópia)')
    await copy.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(copy).toHaveCount(0)
    await expect(
      page.getByRole('list', { name: 'Temas criados' }).getByRole('listitem'),
    ).toHaveCount(2)
    await expect(html).toHaveAttribute('data-theme', key)

    // Removed while in use: the app goes back to the light theme, on this device too.
    await page.getByRole('button', { name: 'Mais ações de Chá da tarde', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Apagar' }).click()
    await page
      .getByRole('alertdialog', { name: 'Apagar o tema Chá da tarde?' })
      .getByRole('button', { name: 'Apagar tema' })
      .click()
    await expect(html).toHaveAttribute('data-theme', 'light')
    await expect(html).not.toHaveAttribute('data-title-face', 'caveat')
    await expect(html).not.toHaveAttribute('data-ui-face', /./u)
    await expect(
      page.getByRole('list', { name: 'Temas criados' }).getByRole('listitem'),
    ).toHaveCount(1)
    await expect
      .poll(async () => ((await readDeviceValue(page, 'theme')) as { choice?: string }).choice)
      .toBe('light')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(html).toHaveAttribute('data-theme', 'light')
  })

  test('the creator is usable from the keyboard: suggestions by arrow keys, Escape asks before discarding', async ({
    app,
  }) => {
    const page = await createVault(app)
    await go(page, '#/configuracoes/aparencia')
    const create = page.getByRole('button', { name: 'Criar tema' })
    await create.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Criar tema' })
    await expect(dialog.getByRole('textbox', { name: 'Nome' })).toBeFocused()
    const papers = dialog.getByRole('radiogroup', { name: 'Cor do papel: sugestões' })
    // The light theme's own paper is the first suggestion; the arrows move along them.
    await papers.getByRole('radio', { name: 'Branco' }).focus()
    // Held as a person's finger holds it: Radix moves focus a moment after the key goes down, and
    // selects what it moved to only while the arrow is still down.
    await page.keyboard.down('ArrowRight')
    await expect(papers.getByRole('radio', { name: 'Creme' })).toBeFocused()
    await page.keyboard.up('ArrowRight')
    await expect(papers.getByRole('radio', { name: 'Creme' })).toBeChecked()
    await expect(dialog.getByRole('textbox', { name: 'Cor do papel: código da cor' })).toHaveValue(
      '#faf5ec',
    )
    // Something changed: leaving asks first, and Escape there keeps the dialog.
    // Radix hands Escape to the layer on top one render after that layer opens or closes (focus
    // moves a render earlier), in the same render that makes the creator inert or live again. An
    // Escape pressed in between, faster than a person can, reaches the layer underneath: wait for
    // the creator's pointer-events to say which layer is on top before pressing.
    const creator = page.locator('.tc-dialog')
    await page.keyboard.press('Escape')
    const ask = page.getByRole('alertdialog', { name: 'Descartar as mudanças?' })
    await expect(ask.getByRole('button', { name: 'Continuar editando' })).toBeFocused()
    await expect(creator).toHaveCSS('pointer-events', 'none')
    await page.keyboard.press('Escape')
    await expect(ask).toHaveCount(0)
    await expect(dialog).toBeVisible()
    await expect(creator).toHaveCSS('pointer-events', 'auto')
    await page.keyboard.press('Escape')
    await ask.getByRole('button', { name: 'Descartar' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(create).toBeFocused()
  })
})

test.describe('a created theme this device remembers', () => {
  const key = 'custom-01JFGONE0000000000000000'
  test.use({
    device: {
      'nav-mode': 'sidebar',
      guides: 'off',
      theme: { choice: key, light: key, dark: 'dark' },
      'theme-custom': [
        {
          key,
          id: '01JFGONE0000000000000000',
          name: 'Antigo',
          scheme: 'light',
          frame: '#f3e6ea',
          css: `[data-theme='${key}']{color-scheme:light;--frame:#f3e6ea;--sheet:#fff8f9;}`,
          fonts: { interface: null, titles: null, text: null },
        },
      ],
    },
  })

  test('shows from the first frame, then falls back to the light theme when the vault does not have it', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    // Before any vault is open, the device's copy is what shows.
    await expect(page.locator('html')).toHaveAttribute('data-theme', key)
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    // A new vault has no settings file yet (nor, for a moment, one whose file a sync deletes and
    // writes again): the light theme shows for now, the device keeps its choice, and lets go of
    // its copy of the theme so a reload does not flash it.
    await expect.poll(async () => readDeviceValue(page, 'theme-custom')).toEqual([])
    expect(await readDeviceValue(page, 'theme')).toEqual({ choice: key, light: key, dark: 'dark' })
  })

  test('falls back for good once the settings file lists the themes without it', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await writeVaultFile(page, '.studydom/settings.json', JSON.stringify({ themes: { items: [] } }))
    await app.open()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect
      .poll(async () => readDeviceValue(page, 'theme'))
      .toEqual({ choice: 'light', light: 'light', dark: 'dark' })
  })

  test('a theme written in the vault by another device is listed and can be used', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await writeVaultFile(
      page,
      '.studydom/settings.json',
      JSON.stringify({
        themes: {
          items: [
            {
              id: '01JFELSEWHERE00000000000',
              name: 'Noite lilás',
              scheme: 'dark',
              paper: '#1c1a27',
              accent: '#bcaaf2',
              fonts: { interface: null, titles: 'cormorant', text: null },
            },
          ],
        },
      }),
    )
    await app.open()
    await go(page, '#/configuracoes/aparencia')
    await page
      .getByRole('radiogroup', { name: 'Tema', exact: true })
      .getByRole('radio', { name: 'Noite lilás', exact: true })
      .click()
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-theme', 'custom-01JFELSEWHERE00000000000')
    await expect(html).toHaveAttribute('data-scheme', 'dark')
    await expect(html).toHaveAttribute('data-title-face', 'cormorant')
  })
})
