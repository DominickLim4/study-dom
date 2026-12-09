import { describe, expect, it, vi } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { addCustomTheme, addTreeSection, SETTINGS_PATH, SettingsUnreadableError } from '@/vault'
import {
  createSettingsStore,
  customThemesStore,
  homeLayoutStore,
  navigationLayoutStore,
  notesTreeStore,
  saveHomeLayout,
  saveNavigationLayout,
  setNoteMarker,
  type SettingsStore,
} from './personal'

function until<T>(store: SettingsStore<T>, predicate: (value: T) => boolean): Promise<T> {
  return vi.waitFor(
    () => {
      const state = store.get()
      if (state.status !== 'ready' || !predicate(state.value)) throw new Error('not yet')
      return state.value
    },
    { timeout: 1000, interval: 5 },
  )
}

describe('settings stores', () => {
  it('reads when first watched, and again when the settings file changes', async () => {
    const fs = createMemoryVaultFS()
    const read = vi.fn(async (vault: VaultFS) => (await vault.stat(SETTINGS_PATH))?.size ?? 0)
    const store = createSettingsStore(fs, read)
    expect(store.get()).toEqual({ status: 'loading' })
    const stop = store.subscribe(() => undefined)
    await until(store, (size) => size === 0)
    await fs.write(SETTINGS_PATH, '{"a":1}')
    await until(store, (size) => size === 7)
    // Other files do not count.
    const calls = read.mock.calls.length
    await fs.write('notes/x.md', 'x')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(read.mock.calls.length).toBe(calls)
    stop()
    // Nobody watching: nothing is read.
    await fs.write(SETTINGS_PATH, '{}')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(read.mock.calls.length).toBe(calls)
  })

  it('shows a value written by this page at once, over a read still on its way', async () => {
    const fs = createMemoryVaultFS()
    let answer: (value: number) => void = () => undefined
    const store = createSettingsStore(
      fs,
      () => new Promise<number>((resolve) => (answer = resolve)),
    )
    const stop = store.subscribe(() => undefined)
    store.show(42)
    answer(1)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(store.get()).toEqual({ status: 'ready', value: 42 })
    stop()
  })

  it('reports a read that fails', async () => {
    const store = createSettingsStore(createMemoryVaultFS(), () => Promise.reject(new Error('io')))
    const stop = store.subscribe(() => undefined)
    await vi.waitFor(() => {
      expect(store.get()).toMatchObject({ status: 'error' })
    })
    stop()
  })

  it('has one store per vault for the tree layout and the created themes', async () => {
    const fs = createMemoryVaultFS()
    await addTreeSection(fs, 'Faculdade')
    await addCustomTheme(fs, { name: 'Matcha', scheme: 'light', paper: '#fff', accent: '#000' })
    expect(notesTreeStore(fs)).toBe(notesTreeStore(fs))
    expect(customThemesStore(fs)).toBe(customThemesStore(fs))
    const stops = [notesTreeStore(fs), customThemesStore(fs)].map((store) =>
      store.subscribe(() => undefined),
    )
    const layout = await until(notesTreeStore(fs), () => true)
    expect(layout.sections.map((section) => section.name)).toEqual(['Faculdade'])
    const themes = await until(customThemesStore(fs), () => true)
    expect(themes.themes.map((theme) => theme.name)).toEqual(['Matcha'])
    for (const stop of stops) stop()
  })
})

describe('setNoteMarker', () => {
  function session(fs: VaultFS, flushed: boolean) {
    const flushes: (VaultPath | undefined)[] = []
    return {
      flushes,
      session: {
        vaultFs: () => fs,
        flushPending: (path?: VaultPath) => {
          flushes.push(path)
          return Promise.resolve(flushed)
        },
      },
    }
  }

  it('saves the open editor of that note first, then writes the marker line', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/Grafos.md', 'Corpo.\n')
    const { session: open, flushes } = session(fs, true)
    const result = await setNoteMarker(open, 'notes/Grafos.md', {
      importance: 'alta',
      pinned: false,
    })
    expect(flushes).toEqual(['notes/Grafos.md'])
    expect(result.status).toBe('saved')
    expect((await fs.readText('notes/Grafos.md')).text).toBe('---\nmarker: alta\n---\nCorpo.\n')
  })

  it('writes nothing while that note holds text that could not be saved', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/Grafos.md', 'Corpo.\n')
    const { session: open } = session(fs, false)
    expect(
      await setNoteMarker(open, 'notes/Grafos.md', { importance: 'alta', pinned: false }),
    ).toEqual({ status: 'unsaved' })
    expect((await fs.readText('notes/Grafos.md')).text).toBe('Corpo.\n')
  })

  it('needs an open vault', async () => {
    await expect(
      setNoteMarker(
        { vaultFs: () => null, flushPending: () => Promise.resolve(true) },
        'notes/a.md',
        { importance: null, pinned: true },
      ),
    ).rejects.toThrow()
  })
})

describe('home layout', () => {
  it('shows each arrangement at once and writes them in order, the last one winning', async () => {
    const fs = createMemoryVaultFS()
    const store = homeLayoutStore(fs)
    const stop = store.subscribe(() => undefined)
    await until(store, (layout) => layout.blocks === null)
    const first = saveHomeLayout(fs, [{ id: 'today' }, { id: 'retention', hidden: true }])
    const second = saveHomeLayout(fs, [{ id: 'retention' }, { id: 'today' }])
    expect(store.get()).toEqual({
      status: 'ready',
      value: { blocks: [{ id: 'retention' }, { id: 'today' }], unreadable: false },
    })
    await Promise.all([first, second])
    expect(JSON.parse((await fs.readText(SETTINGS_PATH)).text)).toEqual({
      home: { blocks: [{ id: 'retention' }, { id: 'today' }] },
    })
    stop()
  })

  it('reads the file again when a write is refused, and passes the refusal on', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"home":')
    const store = homeLayoutStore(fs)
    const stop = store.subscribe(() => undefined)
    await until(store, (layout) => layout.unreadable)
    await expect(saveHomeLayout(fs, [{ id: 'today' }])).rejects.toBeInstanceOf(
      SettingsUnreadableError,
    )
    await until(store, (layout) => layout.unreadable && layout.blocks === null)
    stop()
  })
})

describe('navigation layout', () => {
  it('shows each arrangement at once and writes them in order, the last one winning', async () => {
    const fs = createMemoryVaultFS()
    const store = navigationLayoutStore(fs)
    const stop = store.subscribe(() => undefined)
    await until(store, (layout) => layout.entries === null)
    const first = saveNavigationLayout(fs, [{ group: 'today' }, { area: 'tasks', hidden: true }])
    const last = [{ group: 'today' }, { area: 'review' }, { area: 'tasks' }]
    const second = saveNavigationLayout(fs, last)
    expect(store.get()).toEqual({ status: 'ready', value: { entries: last, unreadable: false } })
    await Promise.all([first, second])
    expect(JSON.parse((await fs.readText(SETTINGS_PATH)).text)).toEqual({
      navigation: { items: last },
    })
    stop()
  })

  it('reads the file again when a write is refused, and passes the refusal on', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"navigation":')
    const store = navigationLayoutStore(fs)
    const stop = store.subscribe(() => undefined)
    await until(store, (layout) => layout.unreadable)
    await expect(saveNavigationLayout(fs, [{ area: 'tasks' }])).rejects.toBeInstanceOf(
      SettingsUnreadableError,
    )
    await until(store, (layout) => layout.unreadable && layout.entries === null)
    stop()
  })
})

describe('settings stores while writes are on their way', () => {
  it('never shows an older layout read from the file after a newer one was shown', async () => {
    const fs = createMemoryVaultFS()
    const store = navigationLayoutStore(fs)
    const seen: unknown[] = []
    const stop = store.subscribe(() => {
      const state = store.get()
      if (state.status === 'ready') seen.push(state.value.entries)
    })
    await until(store, (layout) => layout.entries === null)
    seen.length = 0
    const steps = [
      [{ area: 'tasks' }, { area: 'review' }, { area: 'notes' }],
      [{ area: 'review' }, { area: 'tasks' }, { area: 'notes' }],
      [{ area: 'review' }, { area: 'notes' }, { area: 'tasks' }],
    ]
    const saves = steps.map((entries) => saveNavigationLayout(fs, entries))
    await Promise.all(saves)
    await until(store, (layout) => JSON.stringify(layout.entries) === JSON.stringify(steps[2]))
    // Let any read the last write set off come back.
    await new Promise((resolve) => setTimeout(resolve, 50))
    const last = JSON.stringify(steps[2])
    const after = seen.slice(seen.findIndex((entries) => JSON.stringify(entries) === last))
    expect(after.every((entries) => JSON.stringify(entries) === last)).toBe(true)
    expect(store.get()).toEqual({
      status: 'ready',
      value: { entries: steps[2], unreadable: false },
    })
    stop()
  })
})
