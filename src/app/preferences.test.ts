import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { MUSIC_ENABLED_KEY, createMusicEnabledState, loadMusicEnabled } from './music-enabled'
import { DEFAULT_PREFERENCES, loadDevicePreferences } from './preferences'
import { NAV_MODE_KEY, createNavModeState, loadNavMode } from './shell/nav-mode'
import { createSidebarState, loadSidebarCollapsed, SIDEBAR_KEY } from './shell/sidebar-state'
import { THEME_KEY } from './theme/theme'

describe('device preferences', () => {
  it('reads the saved theme and sidebar state', async () => {
    const { local } = createMemoryPlatform()
    await local.set(THEME_KEY, 'dark')
    await local.set(SIDEBAR_KEY, true)

    expect(await loadDevicePreferences(local)).toEqual({
      theme: { choice: 'dark', light: 'light', dark: 'dark' },
      customThemes: [],
      sidebarCollapsed: true,
      navMode: 'menubar',
      musicEnabled: false,
      noteFaces: { title: 'jost', text: 'jost' },
      attention: DEFAULT_PREFERENCES.attention,
      reading: DEFAULT_PREFERENCES.reading,
    })
  })

  it('opens with the defaults when device storage does not answer in time', async () => {
    const silent: LocalStore = {
      get: () => new Promise(() => undefined),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    }

    expect(await loadDevicePreferences(silent, 10)).toEqual(DEFAULT_PREFERENCES)
  })
})

describe('sidebar state', () => {
  it('saves the collapsed state on the device and notifies', async () => {
    const { local } = createMemoryPlatform()
    const sidebar = createSidebarState(local, false)
    let notified = 0
    sidebar.subscribe(() => {
      notified++
    })

    await sidebar.setCollapsed(true)
    await sidebar.setCollapsed(true)

    expect(sidebar.getSnapshot()).toBe(true)
    expect(notified).toBe(1)
    expect(await loadSidebarCollapsed(local)).toBe(true)
  })

  it('shows the new state only once it is saved, so a reload brings back what was shown', async () => {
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
    const sidebar = createSidebarState(slow, false)

    const collapsing = sidebar.setCollapsed(true)
    expect(sidebar.getSnapshot()).toBe(false)

    saves.shift()?.()
    await collapsing
    expect(sidebar.getSnapshot()).toBe(true)
    expect(await loadSidebarCollapsed(local)).toBe(true)
  })

  it('ends at the last choice when the choices overlap', async () => {
    const { local } = createMemoryPlatform()
    const sidebar = createSidebarState(local, false)
    let notified = 0
    sidebar.subscribe(() => {
      notified++
    })

    await Promise.all([sidebar.setCollapsed(true), sidebar.setCollapsed(false)])

    expect(sidebar.getSnapshot()).toBe(false)
    expect(await loadSidebarCollapsed(local)).toBe(false)
    expect(notified).toBe(0)
  })

  it('reads anything but true as expanded, and survives unreadable storage', async () => {
    const { local } = createMemoryPlatform()
    await local.set(SIDEBAR_KEY, 'yes')
    expect(await loadSidebarCollapsed(local)).toBe(false)

    const broken: LocalStore = {
      get: () => Promise.reject(new Error('blocked')),
      set: () => Promise.reject(new Error('blocked')),
      delete: () => Promise.resolve(),
    }
    expect(await loadSidebarCollapsed(broken)).toBe(false)
    const sidebar = createSidebarState(broken, false)
    await sidebar.setCollapsed(true)
    expect(sidebar.getSnapshot()).toBe(true)
  })
})

describe('navigation mode', () => {
  it('is the menu bar unless a saved mode says otherwise', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadNavMode(local)).toBe('menubar')
    await local.set(NAV_MODE_KEY, 'barra')
    expect(await loadNavMode(local)).toBe('menubar')
    await local.set(NAV_MODE_KEY, 'sidebar')
    expect(await loadDevicePreferences(local)).toMatchObject({ navMode: 'sidebar' })
    const broken: LocalStore = {
      get: () => Promise.reject(new Error('unavailable')),
      set: () => Promise.reject(new Error('unavailable')),
      delete: () => Promise.resolve(),
    }
    expect(await loadNavMode(broken)).toBe('menubar')
    const state = createNavModeState(broken, 'sidebar')
    await state.setMode('menubar')
    expect(state.getSnapshot()).toBe('menubar')
  })

  it('is saved before it is shown, and overlapping changes end at the last one', async () => {
    const { local } = createMemoryPlatform()
    let release: () => void = () => undefined
    const slow: LocalStore = {
      get: (key) => local.get(key),
      set: (key, value) =>
        new Promise((resolve) => {
          release = () => {
            void local.set(key, value).then(resolve)
          }
        }),
      delete: (key) => local.delete(key),
    }
    const state = createNavModeState(slow, 'sidebar')
    let notified = 0
    state.subscribe(() => {
      notified++
    })
    const switching = state.setMode('menubar')
    expect(state.getSnapshot()).toBe('sidebar')
    release()
    await switching
    expect(state.getSnapshot()).toBe('menubar')
    expect(await loadNavMode(local)).toBe('menubar')
    expect(notified).toBe(1)

    const quick = createNavModeState(local, 'menubar')
    await Promise.all([quick.setMode('sidebar'), quick.setMode('menubar')])
    expect(quick.getSnapshot()).toBe('menubar')
    expect(await loadNavMode(local)).toBe('menubar')
  })
})

describe('music player switch', () => {
  it('is off unless a saved true says otherwise', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadMusicEnabled(local)).toBe(false)
    await local.set(MUSIC_ENABLED_KEY, 'true')
    expect(await loadMusicEnabled(local)).toBe(false)
    await local.set(MUSIC_ENABLED_KEY, true)
    expect(await loadDevicePreferences(local)).toMatchObject({ musicEnabled: true })
    const broken: LocalStore = {
      get: () => Promise.reject(new Error('unavailable')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    }
    expect(await loadMusicEnabled(broken)).toBe(false)
  })

  it('turns on only once saved, and off even when saving fails', async () => {
    const { local } = createMemoryPlatform()
    let fail = false
    let release: (() => void) | null = null
    const store: LocalStore = {
      get: (key) => local.get(key),
      set: (key, value) => {
        if (fail) return Promise.reject(new Error('quota'))
        return new Promise<void>((resolve) => {
          release = () => {
            void local.set(key, value).then(resolve)
          }
        })
      },
      delete: (key) => local.delete(key),
    }
    const music = createMusicEnabledState(store, false)
    let notified = 0
    music.subscribe(() => {
      notified++
    })

    const turningOn = music.setEnabled(true)
    expect(music.getSnapshot()).toBe(false)
    ;(release as (() => void) | null)?.()
    expect(await turningOn).toBe(true)
    expect(music.getSnapshot()).toBe(true)
    expect(await loadMusicEnabled(local)).toBe(true)

    fail = true
    expect(await music.setEnabled(false)).toBe(false)
    expect(music.getSnapshot()).toBe(false)
    expect(await music.setEnabled(true)).toBe(false)
    expect(music.getSnapshot()).toBe(false)
    expect(notified).toBe(2)
  })
})
