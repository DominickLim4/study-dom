import { describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { VaultFsError, type LocalStore } from '@/platform/types'
import {
  THEME_KEY,
  createThemeController,
  isThemePreference,
  loadThemePreference,
  resolveTheme,
  toggledPreference,
  type ResolvedTheme,
  type SystemThemeQuery,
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
  const applied: ResolvedTheme[] = []
  const environment = {
    local,
    systemQuery,
    apply: (theme: ResolvedTheme) => {
      applied.push(theme)
    },
  }
  return { systemQuery, applied, local, environment }
}

describe('theme rules', () => {
  it('resolves the system preference from the operating system', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('toggles to the opposite of what is on screen', () => {
    expect(toggledPreference('dark')).toBe('light')
    expect(toggledPreference('light')).toBe('dark')
  })

  it('accepts only the three preferences', () => {
    expect(isThemePreference('system')).toBe(true)
    expect(isThemePreference('sepia')).toBe(false)
    expect(isThemePreference(undefined)).toBe(false)
  })
})

describe('loadThemePreference', () => {
  it('reads the saved preference', async () => {
    const { local } = setup(false)
    await local.set(THEME_KEY, 'dark')

    expect(await loadThemePreference(local)).toBe('dark')
  })

  it('falls back to the system for a missing, invalid or unreadable value', async () => {
    const { local } = setup(false)
    expect(await loadThemePreference(local)).toBe('system')

    await local.set(THEME_KEY, 'purple')
    expect(await loadThemePreference(local)).toBe('system')

    const broken: LocalStore = {
      get: () => Promise.reject(new VaultFsError('unavailable')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    }
    expect(await loadThemePreference(broken)).toBe('system')
  })
})

describe('theme controller', () => {
  it('applies the resolved theme at once', () => {
    const { environment, applied } = setup(true)

    const controller = createThemeController(environment, 'system')

    expect(controller.getSnapshot()).toEqual({ preference: 'system', resolved: 'dark' })
    expect(applied).toEqual(['dark'])
  })

  it('follows the operating system while on system', () => {
    const { environment, applied, systemQuery } = setup(false)
    const controller = createThemeController(environment, 'system')
    const listener = vi.fn()
    controller.subscribe(listener)

    systemQuery.change(true)

    expect(controller.getSnapshot().resolved).toBe('dark')
    expect(applied).toEqual(['light', 'dark'])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('ignores the operating system under an explicit choice', () => {
    const { environment, applied, systemQuery } = setup(false)
    const controller = createThemeController(environment, 'light')

    systemQuery.change(true)

    expect(controller.getSnapshot()).toEqual({ preference: 'light', resolved: 'light' })
    expect(applied).toEqual(['light'])
  })

  it('saves a new preference on the device', async () => {
    const { environment, local } = setup(false)
    const controller = createThemeController(environment, 'system')

    await controller.setPreference('dark')

    expect(controller.getSnapshot()).toEqual({ preference: 'dark', resolved: 'dark' })
    expect(await local.get(THEME_KEY)).toBe('dark')
  })

  it('records a preference change even when the theme on screen stays', async () => {
    const { environment, applied } = setup(true)
    const controller = createThemeController(environment, 'system')
    const listener = vi.fn()
    controller.subscribe(listener)

    await controller.setPreference('dark')

    expect(controller.getSnapshot().preference).toBe('dark')
    expect(applied).toEqual(['dark'])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('toggles to an explicit choice', async () => {
    const { environment } = setup(true)
    const controller = createThemeController(environment, 'system')

    await controller.toggle()
    expect(controller.getSnapshot()).toEqual({ preference: 'light', resolved: 'light' })

    await controller.toggle()
    expect(controller.getSnapshot()).toEqual({ preference: 'dark', resolved: 'dark' })
  })

  it('shows a new preference only once it is saved, so a reload brings back what was shown', async () => {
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
    const controller = createThemeController(environment, 'system')

    const choosing = controller.setPreference('dark')
    expect(controller.getSnapshot().resolved).toBe('light')
    expect(applied).toEqual(['light'])

    saves.shift()?.()
    await choosing
    expect(controller.getSnapshot()).toEqual({ preference: 'dark', resolved: 'dark' })
    expect(await loadThemePreference(local)).toBe('dark')
  })

  it('ends at the last choice when the choices overlap', async () => {
    const { environment, local } = setup(false)
    const controller = createThemeController(environment, 'system')

    await Promise.all([controller.setPreference('dark'), controller.setPreference('light')])

    expect(controller.getSnapshot().preference).toBe('light')
    expect(await loadThemePreference(local)).toBe('light')
  })

  it('keeps the choice for the session when saving fails', async () => {
    const failing: LocalStore = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.reject(new VaultFsError('quota')),
      delete: () => Promise.resolve(),
    }
    const { environment } = setup(false, failing)
    const controller = createThemeController(environment, 'system')

    await controller.setPreference('dark')

    expect(controller.getSnapshot().resolved).toBe('dark')
  })

  it('works where the platform cannot tell the system theme', () => {
    const controller = createThemeController(
      { local: createMemoryPlatform().local, systemQuery: null, apply: () => undefined },
      'system',
    )

    expect(controller.getSnapshot().resolved).toBe('light')
  })

  it('stops listening when disposed', () => {
    const { environment, systemQuery } = setup(false)
    const controller = createThemeController(environment, 'system')
    const stop = controller.subscribe(() => undefined)

    stop()
    controller.dispose()

    expect(systemQuery.listenerCount).toBe(0)
  })
})
