import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { DEFAULT_PREFERENCES, loadDevicePreferences } from './preferences'
import { createSidebarState, loadSidebarCollapsed, SIDEBAR_KEY } from './shell/sidebar-state'
import { THEME_KEY } from './theme/theme'

describe('device preferences', () => {
  it('reads the saved theme and sidebar state', async () => {
    const { local } = createMemoryPlatform()
    await local.set(THEME_KEY, 'dark')
    await local.set(SIDEBAR_KEY, true)

    expect(await loadDevicePreferences(local)).toEqual({ theme: 'dark', sidebarCollapsed: true })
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
