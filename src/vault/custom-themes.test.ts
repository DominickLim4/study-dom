import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { expectUntouched, withHooks } from '@/vault/testing/fs-helpers'
import {
  CUSTOM_THEME_LIMITS,
  addCustomTheme,
  customThemesOf,
  isCustomThemeError,
  parseHexColor,
  readCustomThemes,
  removeCustomTheme,
  renameCustomTheme,
  updateCustomTheme,
  type CustomThemeInput,
} from './custom-themes'
import { SETTINGS_PATH } from './settings'

const matcha: CustomThemeInput = {
  name: 'Matcha',
  scheme: 'light',
  paper: '#F4F1E8',
  accent: '#4a7c59',
  fonts: { interface: 'nunito', titles: 'caveat', text: 'newsreader' },
}

async function withSettings(value: unknown): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(SETTINGS_PATH, typeof value === 'string' ? value : JSON.stringify(value))
  return fs
}

async function settingsOf(fs: VaultFS): Promise<Record<string, unknown>> {
  return JSON.parse((await fs.readText(SETTINGS_PATH)).text) as Record<string, unknown>
}

async function refusal(promise: Promise<unknown>): Promise<string | null> {
  const error = await promise.catch((caught: unknown) => caught)
  return isCustomThemeError(error) ? error.code : null
}

describe('created themes: colours', () => {
  it('takes #rgb and #rrggbb, written as lowercase #rrggbb', () => {
    expect(parseHexColor('#F4F1E8')).toBe('#f4f1e8')
    expect(parseHexColor('#abc')).toBe('#aabbcc')
    for (const value of [
      'f4f1e8',
      '#f4f1e',
      '#f4f1e8ff',
      'rgb(1,2,3)',
      'red',
      '#ggg',
      '',
      42,
      null,
    ]) {
      expect(parseHexColor(value)).toBeNull()
    }
  })
})

describe('created themes: reading', () => {
  it('reads none when the settings have none, are absent or are unreadable', async () => {
    expect(await readCustomThemes(await withSettings('{}'))).toEqual({
      themes: [],
      unreadable: false,
      absent: false,
    })
    // Absent is not the same as listing none: the file may be gone only for a moment (a sync).
    expect(await readCustomThemes(createMemoryVaultFS())).toEqual({
      themes: [],
      unreadable: false,
      absent: true,
    })
    expect(await readCustomThemes(await withSettings('{ cortado'))).toEqual({
      themes: [],
      unreadable: true,
      absent: false,
    })
  })

  it('reads each valid theme; a bad optional field takes its default, a bad required one skips it', () => {
    const themes = customThemesOf({
      themes: {
        items: [
          {
            id: 't1',
            name: 'Sakura',
            scheme: 'dark',
            paper: '#201418',
            accent: '#F2A7C3',
            fonts: { interface: 'Quicksand', titles: 'fraunces' },
            overrides: { sheet: '#2a1b20', 'Bad Token': '#000000', muted: 'pink' },
            extra: 1,
          },
          { id: 't2', name: 'Sem cor', scheme: 'light', paper: 'bege', accent: '#000' },
          { id: 't3', name: 'Esquema', scheme: 'sepia', paper: '#fff', accent: '#000' },
          { id: 't1', name: 'Repetido', scheme: 'light', paper: '#fff', accent: '#000' },
          'texto',
        ],
      },
    })
    expect(themes).toEqual([
      {
        id: 't1',
        name: 'Sakura',
        scheme: 'dark',
        paper: '#201418',
        accent: '#f2a7c3',
        fonts: { interface: null, titles: 'fraunces', text: null },
        overrides: { sheet: '#2a1b20' },
      },
    ])
  })
})

describe('created themes: changing them', () => {
  it('adds a theme with a new id and every field normalized, keeping every other key', async () => {
    const fs = await withSettings({ theme: 'não é desta parte', review: { newPerDay: 3 } })
    const { theme, themes } = await addCustomTheme(fs, matcha)
    expect(theme).toEqual({
      id: theme.id,
      name: 'Matcha',
      scheme: 'light',
      paper: '#f4f1e8',
      accent: '#4a7c59',
      fonts: { interface: 'nunito', titles: 'caveat', text: 'newsreader' },
      overrides: {},
    })
    expect(theme.id).toMatch(/^[0-9A-Z]{26}$/u)
    expect(themes).toEqual([theme])
    const settings = await settingsOf(fs)
    expect(settings['review']).toEqual({ newPerDay: 3 })
    expect(settings['theme']).toBe('não é desta parte')
  })

  it('updates only the fields given, keeping keys and values it does not know', async () => {
    const fs = await withSettings({
      themes: {
        items: [
          {
            id: 't1',
            name: 'Sakura',
            scheme: 'dark',
            paper: '#201418',
            accent: '#f2a7c3',
            fonts: { interface: 'quicksand', future: 'x' },
            overrides: { sheet: '#2a1b20', 'Not A Token': 1 },
            extra: 1,
          },
        ],
      },
    })
    await updateCustomTheme(fs, 't1', { accent: '#E0457B', fonts: { titles: 'caveat' } })
    const [stored] = ((await settingsOf(fs))['themes'] as { items: unknown[] }).items
    expect(stored).toEqual({
      id: 't1',
      name: 'Sakura',
      scheme: 'dark',
      paper: '#201418',
      accent: '#e0457b',
      fonts: { interface: 'quicksand', future: 'x', titles: 'caveat' },
      overrides: { sheet: '#2a1b20', 'Not A Token': 1 },
      extra: 1,
    })
    await updateCustomTheme(fs, 't1', {
      overrides: { muted: '#9a8a90' },
      fonts: { interface: null },
    })
    const [after] = (await readCustomThemes(fs)).themes
    expect(after?.overrides).toEqual({ muted: '#9a8a90' })
    expect(after?.fonts).toEqual({ interface: null, titles: 'caveat', text: null })
  })

  it('renames and removes', async () => {
    const fs = createMemoryVaultFS()
    const first = (await addCustomTheme(fs, matcha)).theme
    const second = (await addCustomTheme(fs, { ...matcha, name: 'Café com leite' })).theme
    await renameCustomTheme(fs, first.id, '  Matcha   claro ')
    expect((await readCustomThemes(fs)).themes.map((theme) => theme.name)).toEqual([
      'Matcha claro',
      'Café com leite',
    ])
    expect(await removeCustomTheme(fs, first.id)).toEqual([second])
    expect((await readCustomThemes(fs)).themes).toEqual([second])
  })

  it('refuses what is not valid, a repeated name, an unknown id and too many', async () => {
    const fs = createMemoryVaultFS()
    const { theme } = await addCustomTheme(fs, matcha)
    await expectUntouched(fs, async () => {
      expect(await refusal(addCustomTheme(fs, { ...matcha, name: 'MATCHA' }))).toBe('duplicate')
      expect(await refusal(addCustomTheme(fs, { ...matcha, name: '' }))).toBe('invalid')
      expect(await refusal(addCustomTheme(fs, { ...matcha, name: 'a\nb' }))).toBe('invalid')
      expect(
        await refusal(
          addCustomTheme(fs, { ...matcha, name: 'x'.repeat(CUSTOM_THEME_LIMITS.nameLength + 1) }),
        ),
      ).toBe('invalid')
      expect(await refusal(addCustomTheme(fs, { ...matcha, name: 'B', paper: 'bege' }))).toBe(
        'invalid',
      )
      expect(
        await refusal(addCustomTheme(fs, { ...matcha, name: 'B', scheme: 'sepia' as never })),
      ).toBe('invalid')
      expect(
        await refusal(addCustomTheme(fs, { ...matcha, name: 'B', fonts: { text: 'Comic Sans' } })),
      ).toBe('invalid')
      expect(
        await refusal(addCustomTheme(fs, { ...matcha, name: 'B', overrides: { sheet: 'pink' } })),
      ).toBe('invalid')
      expect(await refusal(updateCustomTheme(fs, 'nenhum', { accent: '#000' }))).toBe('not-found')
      expect(await refusal(renameCustomTheme(fs, 'nenhum', 'X'))).toBe('not-found')
      expect(await refusal(removeCustomTheme(fs, 'nenhum'))).toBe('not-found')
    })
    // Its own name in another case is not a repeat.
    await renameCustomTheme(fs, theme.id, 'matcha')
    for (let count = 1; count < CUSTOM_THEME_LIMITS.themes; count++) {
      await addCustomTheme(fs, { ...matcha, name: `Tema ${String(count)}` })
    }
    expect(await refusal(addCustomTheme(fs, { ...matcha, name: 'Um a mais' }))).toBe('full')
  })

  it('never writes over an unreadable settings file', async () => {
    const fs = await withSettings('{ cortado')
    await expectUntouched(fs, async () => {
      expect(await refusal(addCustomTheme(fs, matcha))).toBe('unreadable')
    })
  })

  it('keeps a theme added meanwhile on another device', async () => {
    const base = createMemoryVaultFS()
    let raced = false
    const fs = withHooks(base, {
      beforeWrite: async () => {
        if (raced) return
        raced = true
        await addCustomTheme(base, { ...matcha, name: 'Lavanda' })
      },
    })
    await addCustomTheme(fs, matcha)
    expect((await readCustomThemes(base)).themes.map((theme) => theme.name)).toEqual([
      'Lavanda',
      'Matcha',
    ])
  })
})
