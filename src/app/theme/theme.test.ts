import { describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { VaultFsError, type LocalStore } from '@/platform/types'
import type { ThemeId } from '@/ui/themes'
import {
  DEFAULT_THEME_SETTING,
  THEME_KEY,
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
  const applied: ThemeId[] = []
  const environment = {
    local,
    systemQuery,
    apply: (theme: ThemeId) => {
      applied.push(theme)
    },
  }
  return { systemQuery, applied, local, environment }
}

const pair = (
  choice: ThemeSetting['choice'],
  light: ThemeId = 'light',
  dark: ThemeId = 'dark',
) => ({
  choice,
  light,
  dark,
})
const SYSTEM = pair('system')

describe('theme rules', () => {
  it('opens in the light theme on a device that never chose', () => {
    expect(DEFAULT_THEME_SETTING).toEqual(pair('light'))
    expect(resolveTheme(DEFAULT_THEME_SETTING, true)).toBe('light')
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

  it('accepts only system and the six themes as a choice', () => {
    expect(isThemeChoice('system')).toBe(true)
    expect(isThemeChoice('cerrado')).toBe(true)
    expect(isThemeChoice('sepia')).toBe(false)
    expect(isThemeChoice(undefined)).toBe(false)
  })

  it('reads what older versions stored as the same theme', () => {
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
      pair('light'),
    )
    expect(parseThemeSetting(null)).toEqual(pair('light'))
    expect(parseThemeSetting(42)).toEqual(pair('light'))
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
