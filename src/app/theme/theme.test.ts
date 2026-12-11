import { describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { VaultFsError, type LocalStore } from '@/platform/types'
import {
  builtInThemeOf,
  CUSTOM_THEMES_KEY,
  DEFAULT_THEME_SETTING,
  THEME_KEY,
  customThemeKey,
  loadCustomThemeCache,
  parseCustomThemeEntry,
  type CustomThemeEntry,
  type ThemeKey,
  type ThemeLook,
  chosenSetting,
  createThemeController,
  isThemeChoice,
  loadThemeSetting,
  parseThemeSetting,
  resolveTheme,
  toggledSetting,
  type SystemThemeQuery,
  type ThemeSetting,
} from './theme'

class FakeSystemQuery implements SystemThemeQuery {
  private listeners = new Set<() => void>()
  constructor(public matches: boolean) {}
  addEventListener(_type: 'change', listener: () => void) {
    this.listeners.add(listener)
  }
  removeEventListener(_type: 'change', listener: () => void) {
    this.listeners.delete(listener)
  }
  change(matches: boolean) {
    this.matches = matches
    for (const listener of this.listeners) listener()
  }
  get listenerCount() {
    return this.listeners.size
  }
}

function setup(systemDark: boolean, local: LocalStore = createMemoryPlatform().local) {
  const systemQuery = new FakeSystemQuery(systemDark)
  const applied: ThemeKey[] = []
  const looks: ThemeLook[] = []
  const installed: string[] = []
  const environment = {
    local,
    systemQuery,
    apply: (theme: ThemeKey, look: ThemeLook) => {
      applied.push(theme)
      looks.push(look)
    },
    install: (css: string) => {
      installed.push(css)
    },
  }
  return { systemQuery, applied, looks, installed, local, environment }
}

const pair = (
  choice: ThemeSetting['choice'],
  light: ThemeKey = 'light',
  dark: ThemeKey = 'dark',
) => ({
  choice,
  light,
  dark,
})
const SYSTEM = pair('system')

describe('theme rules', () => {
  it('opens in the light theme on a device that never chose', () => {
    expect(DEFAULT_THEME_SETTING).toEqual(pair('light', 'light', 'ardosia'))
    expect(resolveTheme(DEFAULT_THEME_SETTING, true)).toBe('light')
  })

  it('pairs Ardósia with a dark system on a device that never chose its pair', () => {
    expect(resolveTheme(chosenSetting(DEFAULT_THEME_SETTING, 'system'), true)).toBe('ardosia')
    // A pair already stored keeps its dark half, Grafite included.
    expect(parseThemeSetting(pair('system'))).toEqual(pair('system', 'light', 'dark'))
    expect(resolveTheme(parseThemeSetting(pair('system')), true)).toBe('dark')
    // A stored pair whose dark half cannot be read starts from the default.
    expect(parseThemeSetting({ choice: 'system', light: 'geada' })).toEqual(
      pair('system', 'geada', 'ardosia'),
    )
  })

  it('follows the operating system through the light/dark pair', () => {
    expect(resolveTheme(SYSTEM, true)).toBe('dark')
    expect(resolveTheme(SYSTEM, false)).toBe('light')
    expect(resolveTheme(pair('system', 'aurora', 'madrugada'), true)).toBe('madrugada')
    expect(resolveTheme(pair('system', 'aurora', 'madrugada'), false)).toBe('aurora')
    expect(resolveTheme(pair('cerrado'), false)).toBe('cerrado')
    expect(resolveTheme(pair('geada'), true)).toBe('geada')
  })

  it('toggles to the other half of the pair, as an explicit choice', () => {
    expect(toggledSetting(pair('light', 'geada', 'cerrado'), false)).toEqual(
      pair('cerrado', 'geada', 'cerrado'),
    )
    expect(toggledSetting(pair('system', 'geada', 'cerrado'), true)).toEqual(
      pair('geada', 'geada', 'cerrado'),
    )
    expect(toggledSetting(pair('madrugada'), false).choice).toBe('light')
  })

  it('makes a theme picked by name the half of the pair of its scheme', () => {
    expect(chosenSetting(SYSTEM, 'aurora')).toEqual(pair('aurora', 'aurora', 'dark'))
    expect(chosenSetting(SYSTEM, 'cerrado')).toEqual(pair('cerrado', 'light', 'cerrado'))
    expect(chosenSetting(pair('geada', 'geada', 'madrugada'), 'system')).toEqual(
      pair('system', 'geada', 'madrugada'),
    )
  })

  it('accepts only system, the built-in themes and created ones as a choice', () => {
    expect(isThemeChoice('system')).toBe(true)
    expect(isThemeChoice('cerrado')).toBe(true)
    expect(isThemeChoice('sakura-noturna')).toBe(true)
    expect(isThemeChoice('custom-01JF00000000000000000000AB')).toBe(true)
    expect(isThemeChoice("custom-x'] body {")).toBe(false)
    expect(isThemeChoice('sepia')).toBe(false)
    expect(isThemeChoice(undefined)).toBe(false)
  })

  it('reads what older versions stored as the same theme, with the pair it had (Papel and Grafite)', () => {
    expect(parseThemeSetting('system')).toEqual(SYSTEM)
    expect(parseThemeSetting('light')).toEqual(pair('light'))
    expect(parseThemeSetting('dark')).toEqual(pair('dark'))
  })

  it('repairs a stored setting it cannot use in full', () => {
    expect(parseThemeSetting(pair('aurora', 'aurora', 'cerrado'))).toEqual(
      pair('aurora', 'aurora', 'cerrado'),
    )
    // A dark theme cannot be the light half, and an unknown choice is the default, light.
    expect(parseThemeSetting({ choice: 'purple', light: 'cerrado', dark: 7 })).toEqual(
      pair('light', 'light', 'ardosia'),
    )
    expect(parseThemeSetting(null)).toEqual(DEFAULT_THEME_SETTING)
    expect(parseThemeSetting(42)).toEqual(DEFAULT_THEME_SETTING)
  })
})

describe('builtInThemeOf', () => {
  it('is the theme shown when it is a built-in one', () => {
    expect(builtInThemeOf('light', 'light')).toBe('light')
    expect(builtInThemeOf('madrugada', 'dark')).toBe('madrugada')
  })

  it('is the built-in theme of the same scheme for a created theme', () => {
    expect(builtInThemeOf(customThemeKey('a1'), 'light')).toBe('light')
    expect(builtInThemeOf(customThemeKey('a1'), 'dark')).toBe('ardosia')
  })
})

describe('loadThemeSetting', () => {
  it('reads the saved setting', async () => {
    const { local } = setup(false)
    await local.set(THEME_KEY, pair('geada', 'geada', 'dark'))

    expect(await loadThemeSetting(local)).toEqual(pair('geada', 'geada', 'dark'))
  })

  it('reads a value saved before there were six themes', async () => {
    const { local } = setup(false)
    await local.set(THEME_KEY, 'dark')

    expect(await loadThemeSetting(local)).toEqual(pair('dark'))
  })

  it('falls back to the light theme for a missing, invalid or unreadable value', async () => {
    const { local } = setup(false)
    expect(await loadThemeSetting(local)).toEqual(DEFAULT_THEME_SETTING)

    await local.set(THEME_KEY, 'purple')
    expect(await loadThemeSetting(local)).toEqual(DEFAULT_THEME_SETTING)

    const broken: LocalStore = {
      get: () => Promise.reject(new VaultFsError('unavailable')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    }
    expect(await loadThemeSetting(broken)).toEqual(DEFAULT_THEME_SETTING)
  })
})

describe('theme controller', () => {
  it('applies the resolved theme at once', () => {
    const { environment, applied } = setup(true)

    const controller = createThemeController(environment, SYSTEM)

    expect(controller.getSnapshot()).toEqual({
      setting: SYSTEM,
      theme: 'dark',
      resolved: 'dark',
      systemDark: true,
      custom: [],
    })
    expect(applied).toEqual(['dark'])
  })

  it('follows the operating system while on system', () => {
    const { environment, applied, systemQuery } = setup(false)
    const controller = createThemeController(environment, pair('system', 'geada', 'madrugada'))
    const listener = vi.fn()
    controller.subscribe(listener)

    systemQuery.change(true)

    expect(controller.getSnapshot()).toMatchObject({ theme: 'madrugada', resolved: 'dark' })
    expect(applied).toEqual(['geada', 'madrugada'])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('ignores the operating system under an explicit choice, but still reports it', () => {
    const { environment, applied, systemQuery } = setup(false)
    const controller = createThemeController(environment, pair('aurora'))
    const listener = vi.fn()
    controller.subscribe(listener)

    systemQuery.change(true)

    expect(controller.getSnapshot()).toMatchObject({ theme: 'aurora', systemDark: true })
    expect(applied).toEqual(['aurora'])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('saves a new setting on the device', async () => {
    const { environment, local } = setup(false)
    const controller = createThemeController(environment, SYSTEM)

    await controller.choose('cerrado')

    expect(controller.getSnapshot()).toMatchObject({ theme: 'cerrado', resolved: 'dark' })
    expect(await local.get(THEME_KEY)).toEqual(pair('cerrado', 'light', 'cerrado'))
  })

  it('records a setting change even when the theme on screen stays', async () => {
    const { environment, applied } = setup(true)
    const controller = createThemeController(environment, SYSTEM)
    const listener = vi.fn()
    controller.subscribe(listener)

    await controller.choose('dark')

    expect(controller.getSnapshot().setting.choice).toBe('dark')
    expect(applied).toEqual(['dark'])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('changes the pair without leaving the system', async () => {
    const { environment, applied } = setup(true)
    const controller = createThemeController(environment, SYSTEM)

    await controller.setSetting(pair('system', 'light', 'madrugada'))

    expect(controller.getSnapshot()).toMatchObject({ theme: 'madrugada' })
    expect(applied).toEqual(['dark', 'madrugada'])
  })

  it('toggles to an explicit choice and back', async () => {
    const { environment } = setup(true)
    const controller = createThemeController(environment, pair('system', 'aurora', 'dark'))

    await controller.toggle()
    expect(controller.getSnapshot().theme).toBe('aurora')

    await controller.toggle()
    expect(controller.getSnapshot().theme).toBe('dark')
  })

  it('shows a new setting only once it is saved, so a reload brings back what was shown', async () => {
    const { local } = createMemoryPlatform()
    const saves: (() => void)[] = []
    const slow: LocalStore = {
      get: (key) => local.get(key),
      set: (key, value) =>
        new Promise<void>((resolve) => {
          saves.push(() => {
            void local.set(key, value).then(resolve)
          })
        }),
      delete: (key) => local.delete(key),
    }
    const { environment, applied } = setup(false, slow)
    const controller = createThemeController(environment, SYSTEM)

    const choosing = controller.choose('geada')
    expect(controller.getSnapshot().theme).toBe('light')
    expect(applied).toEqual(['light'])

    saves.shift()?.()
    await choosing
    expect(controller.getSnapshot().theme).toBe('geada')
    expect((await loadThemeSetting(local)).choice).toBe('geada')
  })

  it('ends at the last choice when the choices overlap', async () => {
    const { environment, local } = setup(false)
    const controller = createThemeController(environment, SYSTEM)

    await Promise.all([controller.choose('dark'), controller.choose('aurora')])

    expect(controller.getSnapshot().setting.choice).toBe('aurora')
    expect((await loadThemeSetting(local)).choice).toBe('aurora')
  })

  it('keeps the choice for the session when saving fails', async () => {
    const failing: LocalStore = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.reject(new VaultFsError('quota')),
      delete: () => Promise.resolve(),
    }
    const { environment } = setup(false, failing)
    const controller = createThemeController(environment, SYSTEM)

    await controller.choose('madrugada')

    expect(controller.getSnapshot().theme).toBe('madrugada')
  })

  it('works where the platform cannot tell the system theme', () => {
    const controller = createThemeController(
      { local: createMemoryPlatform().local, systemQuery: null, apply: () => undefined },
      SYSTEM,
    )

    expect(controller.getSnapshot().theme).toBe('light')
  })

  it('stops listening when disposed', () => {
    const { environment, systemQuery } = setup(false)
    const controller = createThemeController(environment, SYSTEM)
    const stop = controller.subscribe(() => undefined)

    stop()
    controller.dispose()

    expect(systemQuery.listenerCount).toBe(0)
  })
})

const MATCHA_ID = '01JF00000000000000000000AB'
const MATCHA = customThemeKey(MATCHA_ID)
function entry(
  id: string,
  scheme: 'light' | 'dark' = 'light',
  name = 'Meu tema',
): CustomThemeEntry {
  const key = customThemeKey(id)
  return {
    key,
    id,
    name,
    scheme,
    frame: scheme === 'light' ? '#ecf3dd' : '#121a11',
    css: `[data-theme='${key}']{color-scheme:${scheme};--frame:#ecf3dd;}`,
    fonts: { interface: 'nunito', titles: 'caveat', text: null },
  }
}

describe('created themes', () => {
  it('keeps a created theme in the setting, and shows it only once it is known', () => {
    const setting = parseThemeSetting({ choice: MATCHA, light: MATCHA, dark: 'cerrado' })
    expect(setting).toEqual(pair(MATCHA, MATCHA, 'cerrado'))
    const known = new Map([[MATCHA, entry(MATCHA_ID)]])
    expect(resolveTheme(setting, false, known)).toBe(MATCHA)
    // Not on this page (removed, or another vault): the light theme.
    expect(resolveTheme(setting, false)).toBe('light')
    expect(resolveTheme(pair('system', MATCHA, 'cerrado'), false)).toBe('light')
    expect(resolveTheme(pair('system', 'aurora', customThemeKey('gone')), true)).toBe('ardosia')
  })

  it('makes a created theme the half of the pair of its own scheme', () => {
    const night = customThemeKey('NIGHT')
    const known = new Map([[night, entry('NIGHT', 'dark')]])
    expect(chosenSetting(SYSTEM, night, known)).toEqual(pair(night, 'light', night))
    expect(toggledSetting(pair(night, 'geada', night), false, known).choice).toBe('geada')
  })

  it('opens in a created theme from the device, before the vault is read', async () => {
    const { environment, applied, looks, installed, local } = setup(false)
    const kept = entry(MATCHA_ID)
    await local.set(CUSTOM_THEMES_KEY, [kept, { key: 'custom-bad', css: '<script>' }])
    const cached = await loadCustomThemeCache(local)
    expect(cached).toEqual([kept])

    const controller = createThemeController(environment, pair(MATCHA, MATCHA, 'dark'), cached)

    expect(applied).toEqual([MATCHA])
    expect(looks[0]).toEqual({ scheme: 'light', frame: '#ecf3dd', fonts: kept.fonts })
    expect(installed).toEqual([kept.css])
    expect(controller.getSnapshot()).toMatchObject({ theme: MATCHA, resolved: 'light' })
  })

  it('keeps on the device the created themes its setting names, and only those', async () => {
    const { environment, local } = setup(false)
    const controller = createThemeController(environment, SYSTEM)
    const other = entry('OTHER', 'light', 'Outro')
    controller.setCustomThemes([entry(MATCHA_ID), other], true)

    await controller.choose(MATCHA)
    expect(await local.get(CUSTOM_THEMES_KEY)).toEqual([entry(MATCHA_ID)])
    expect(controller.getSnapshot().custom.map((item) => item.name)).toEqual(['Meu tema', 'Outro'])

    await controller.choose('sakura')
    expect(await local.get(CUSTOM_THEMES_KEY)).toEqual([])
  })

  it('shows an edited theme at once, and falls back to the light theme when it is removed', async () => {
    const { environment, applied, looks, local } = setup(false)
    const controller = createThemeController(environment, SYSTEM)
    controller.setCustomThemes([entry(MATCHA_ID)], false)
    await controller.choose(MATCHA)
    expect(applied.at(-1)).toBe(MATCHA)

    const edited = { ...entry(MATCHA_ID), fonts: { interface: null, titles: null, text: null } }
    controller.setCustomThemes([edited], true)
    expect(looks.at(-1)?.fonts.interface).toBeNull()

    controller.setCustomThemes([], true)
    expect(controller.getSnapshot()).toMatchObject({ theme: 'light' })
    expect(applied.at(-1)).toBe('light')
    await vi.waitFor(async () => {
      expect(await local.get(THEME_KEY)).toEqual(pair('light', 'light', 'dark'))
    })
  })

  it('falls back for this session only, and comes back when the theme does', async () => {
    const { environment, applied, local } = setup(false)
    const chosen = pair(MATCHA, MATCHA, 'dark')
    await local.set(THEME_KEY, chosen)
    await local.set(CUSTOM_THEMES_KEY, [entry(MATCHA_ID)])
    const controller = createThemeController(environment, chosen, [entry(MATCHA_ID)])
    controller.setCustomThemes([entry(MATCHA_ID)], true)

    // The vault's settings file is gone for a moment (a sync deleting and writing it again).
    controller.setCustomThemes([], true, 'session')
    expect(controller.getSnapshot()).toMatchObject({ theme: 'light', setting: chosen })
    expect(applied.at(-1)).toBe('light')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(await local.get(THEME_KEY)).toEqual(chosen)

    controller.setCustomThemes([entry(MATCHA_ID)], true)
    expect(controller.getSnapshot().theme).toBe(MATCHA)
    expect(applied.at(-1)).toBe(MATCHA)
    expect(await local.get(THEME_KEY)).toEqual(chosen)
    expect(await local.get(CUSTOM_THEMES_KEY)).toEqual([entry(MATCHA_ID)])
  })

  it('does not drop a theme it was only told about in part', async () => {
    const { environment, local } = setup(false)
    const controller = createThemeController(environment, pair(MATCHA, MATCHA, 'dark'), [
      entry(MATCHA_ID),
    ])
    controller.setCustomThemes([entry('NEW')], false)
    expect(controller.getSnapshot().theme).toBe(MATCHA)
    expect(await local.get(THEME_KEY)).toBeUndefined()
  })

  it('refuses a kept entry that is not one it wrote', () => {
    const good = entry(MATCHA_ID)
    expect(parseCustomThemeEntry(good)).toEqual(good)
    expect(parseCustomThemeEntry({ ...good, css: `${good.css}</style><script>` })).toBeNull()
    expect(parseCustomThemeEntry({ ...good, css: "[data-theme='custom-OTHER']{}" })).toBeNull()
    expect(parseCustomThemeEntry({ ...good, id: 'OTHER' })).toBeNull()
    expect(parseCustomThemeEntry({ ...good, frame: 'red' })).toBeNull()
    // A face this version does not know, or not for that role, reads as the default.
    expect(
      parseCustomThemeEntry({ ...good, fonts: { interface: 'caveat', titles: 'papyrus' } })?.fonts,
    ).toEqual({ interface: null, titles: null, text: null })
  })
})
