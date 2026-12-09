import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { Stat, VaultFS, WriteOptions } from '@/platform/types'
import {
  arrangeNavigation,
  flattenNavigation,
  readNavigationLayout,
  writeNavigation,
  type NavigationEntry,
} from './navigation-layout'
import { SETTINGS_PATH, SettingsUnreadableError } from './settings'

// The app's areas in the order and groups the person chose, and which are hidden, in the vault's
// shared settings (`.studydom/settings.json`, `navigation.items`): one flat list of group dividers
// ({group}) and areas ({area, hidden?}); an area belongs to the divider above it. The ids are the
// app's; this module only knows the defaults it is handed.

const DEFAULTS = [
  { id: 'today', items: ['home', 'tasks', 'review'] },
  { id: 'library', items: ['notes', 'courses'] },
  { id: 'practice', items: ['problems'] },
  { id: 'writing', items: ['blog'] },
]

const shown = (id: string) => ({ id, hidden: false })

async function settings(fs: VaultFS): Promise<unknown> {
  return JSON.parse((await fs.readText(SETTINGS_PATH)).text) as unknown
}

describe('arrangeNavigation', () => {
  it('is the default groups and order, every area shown, when nothing was chosen', () => {
    expect(arrangeNavigation(null, DEFAULTS)).toEqual([
      { id: 'today', areas: [shown('home'), shown('tasks'), shown('review')] },
      { id: 'library', areas: [shown('notes'), shown('courses')] },
      { id: 'practice', areas: [shown('problems')] },
      { id: 'writing', areas: [shown('blog')] },
    ])
  })

  it('puts each area in the group of the divider above it, in the chosen order', () => {
    const stored: NavigationEntry[] = [
      { group: 'today' },
      { area: 'home' },
      { area: 'review' },
      { group: 'practice' },
      { area: 'problems' },
      { area: 'courses' },
      { group: 'library' },
      { area: 'notes' },
      { area: 'tasks', hidden: true },
      { group: 'writing' },
      { area: 'blog' },
    ]
    expect(arrangeNavigation(stored, DEFAULTS)).toEqual([
      { id: 'today', areas: [shown('home'), shown('review')] },
      { id: 'practice', areas: [shown('problems'), shown('courses')] },
      { id: 'library', areas: [shown('notes'), { id: 'tasks', hidden: true }] },
      { id: 'writing', areas: [shown('blog')] },
    ])
  })

  it('keeps the first area of the first group first and shown, whatever the list says', () => {
    const stored: NavigationEntry[] = [
      { group: 'library' },
      { area: 'notes' },
      { area: 'home', hidden: true },
      { group: 'today' },
      { area: 'tasks' },
    ]
    const groups = arrangeNavigation(stored, DEFAULTS)
    expect(groups[0]).toEqual({
      id: 'today',
      areas: [shown('home'), shown('tasks'), shown('review')],
    })
    expect(groups[1]).toEqual({ id: 'library', areas: [shown('notes'), shown('courses')] })
  })

  it('puts areas listed before any divider in the first group', () => {
    const stored: NavigationEntry[] = [{ area: 'blog' }, { group: 'library' }, { area: 'notes' }]
    expect(arrangeNavigation(stored, DEFAULTS)[0]).toEqual({
      id: 'today',
      areas: [shown('home'), shown('blog'), shown('tasks'), shown('review')],
    })
  })

  it('leaves out ids it does not know, and a repeated area after its first place', () => {
    const stored: NavigationEntry[] = [
      { group: 'today' },
      { area: 'weather' },
      { group: 'later' },
      { area: 'tasks' },
      { area: 'tasks', hidden: true },
    ]
    const groups = arrangeNavigation(stored, DEFAULTS)
    expect(groups.map((group) => group.id)).toEqual(['today', 'library', 'practice', 'writing'])
    expect(groups[0]?.areas).toEqual([shown('home'), shown('tasks'), shown('review')])
  })

  it('puts an area the list does not name at the end of its default group, shown', () => {
    // 'questions' is new to the app: a list saved before it does not name it.
    const defaults = [
      ...DEFAULTS.slice(0, 2),
      { id: 'practice', items: ['problems', 'questions'] },
      ...DEFAULTS.slice(3),
    ]
    const stored: NavigationEntry[] = [
      { group: 'today' },
      { area: 'home' },
      { area: 'tasks' },
      { area: 'review' },
      { group: 'practice' },
      { area: 'courses' },
      { area: 'problems', hidden: true },
      { group: 'library' },
      { area: 'notes' },
      { group: 'writing' },
      { area: 'blog' },
    ]
    expect(arrangeNavigation(stored, defaults)[1]).toEqual({
      id: 'practice',
      areas: [shown('courses'), { id: 'problems', hidden: true }, shown('questions')],
    })
  })

  it('puts a group the list does not name at the end, with its areas the list does not name', () => {
    const stored: NavigationEntry[] = [
      { group: 'today' },
      { area: 'home' },
      { group: 'library' },
      { area: 'notes' },
      { area: 'blog' },
    ]
    expect(arrangeNavigation(stored, DEFAULTS)).toEqual([
      { id: 'today', areas: [shown('home'), shown('tasks'), shown('review')] },
      { id: 'library', areas: [shown('notes'), shown('blog'), shown('courses')] },
      { id: 'practice', areas: [shown('problems')] },
      { id: 'writing', areas: [] },
    ])
  })

  it('gives back the same arrangement from its own flat list', () => {
    const stored: NavigationEntry[] = [
      { group: 'practice' },
      { area: 'courses', hidden: true },
      { group: 'today' },
      { area: 'tasks' },
    ]
    const once = arrangeNavigation(stored, DEFAULTS)
    expect(arrangeNavigation(flattenNavigation(once), DEFAULTS)).toEqual(once)
  })
})

describe('flattenNavigation', () => {
  it('lists each group divider, then its areas, hidden ones marked', () => {
    expect(
      flattenNavigation([
        { id: 'today', areas: [shown('home'), { id: 'tasks', hidden: true }] },
        { id: 'writing', areas: [] },
      ]),
    ).toEqual([
      { group: 'today' },
      { area: 'home' },
      { area: 'tasks', hidden: true },
      { group: 'writing' },
    ])
  })
})

describe('readNavigationLayout', () => {
  it('reads no choice from a vault without settings, or settings without the key', async () => {
    const fs = createMemoryVaultFS()
    expect(await readNavigationLayout(fs)).toEqual({ entries: null, unreadable: false })
    await fs.write(SETTINGS_PATH, '{"review":{"newPerDay":5},"navigation":{"items":"x"}}')
    expect(await readNavigationLayout(fs)).toEqual({ entries: null, unreadable: false })
  })

  it('reads the entries that are dividers or areas and skips the rest', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({
        navigation: {
          items: [
            { group: 'today', note: 'x' },
            { area: 'tasks', hidden: true },
            'review',
            { area: 'Bad Id' },
            { group: 'library', area: 'notes' },
            { area: 'notes', hidden: 'yes' },
            { id: 'blog' },
          ],
        },
      }),
    )
    expect(await readNavigationLayout(fs)).toEqual({
      entries: [{ group: 'today' }, { area: 'tasks', hidden: true }, { area: 'notes' }],
      unreadable: false,
    })
  })

  it('reads only the first 100 entries for the screen', async () => {
    const fs = createMemoryVaultFS()
    const items = [{ area: 'notes' }, ...Array.from({ length: 99 }, () => 'x'), { area: 'blog' }]
    await fs.write(SETTINGS_PATH, JSON.stringify({ navigation: { items } }))
    expect(await readNavigationLayout(fs)).toEqual({
      entries: [{ area: 'notes' }],
      unreadable: false,
    })
  })

  it('says when the file cannot be read', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"navigation":')
    expect(await readNavigationLayout(fs)).toEqual({ entries: null, unreadable: true })
  })
})

describe('writeNavigation', () => {
  it('writes the list, keeping every other key of the file and of `navigation`', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({ review: { newPerDay: 5 }, navigation: { compact: true } }),
    )
    const entries: NavigationEntry[] = [{ group: 'today' }, { area: 'tasks', hidden: true }]
    expect(await writeNavigation(fs, entries)).toEqual(entries)
    expect(await settings(fs)).toEqual({
      review: { newPerDay: 5 },
      navigation: { compact: true, items: [{ group: 'today' }, { area: 'tasks', hidden: true }] },
    })
  })

  it('keeps an unknown entry in its place, and what each entry holds besides its id and hidden', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({
        navigation: {
          items: [
            { group: 'today', color: 'teal' },
            { area: 'tasks', pinned: 1, hidden: true },
            { area: 'weather', hidden: true },
            'not-an-entry',
            { group: 'library' },
          ],
        },
      }),
    )
    await writeNavigation(fs, [
      { group: 'library' },
      { group: 'today' },
      { area: 'tasks' },
      { area: 'notes', hidden: true },
    ])
    expect(await settings(fs)).toEqual({
      navigation: {
        items: [
          { group: 'library' },
          { group: 'today', color: 'teal' },
          { area: 'weather', hidden: true },
          'not-an-entry',
          { area: 'tasks', pinned: 1 },
          { area: 'notes', hidden: true },
        ],
      },
    })
  })

  it('writes nothing when nothing changes', async () => {
    const fs = createMemoryVaultFS()
    const text = '{"navigation":{"items":[{"group":"today"},{"area":"tasks"}]}}'
    await fs.write(SETTINGS_PATH, text)
    const before = await fs.stat(SETTINGS_PATH)
    await writeNavigation(fs, [{ group: 'today' }, { area: 'tasks', hidden: false }])
    expect(await fs.stat(SETTINGS_PATH)).toEqual(before)
    expect((await fs.readText(SETTINGS_PATH)).text).toBe(text)
  })

  it('never writes over a settings file it cannot read', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"themes":')
    await expect(writeNavigation(fs, [{ area: 'tasks' }])).rejects.toBeInstanceOf(
      SettingsUnreadableError,
    )
    expect((await fs.readText(SETTINGS_PATH)).text).toBe('{"themes":')
  })

  it('refuses an id that is not one, before reading anything', async () => {
    const fs = createMemoryVaultFS()
    await expect(writeNavigation(fs, [{ area: 'Não' }])).rejects.toBeInstanceOf(RangeError)
    await expect(writeNavigation(fs, [{ group: '' }])).rejects.toBeInstanceOf(RangeError)
    expect(await fs.stat(SETTINGS_PATH)).toBeNull()
  })

  it('applies the change again over a change made elsewhere in between', async () => {
    const base = createMemoryVaultFS()
    await base.write(SETTINGS_PATH, '{"review":{"newPerDay":5}}')
    let raced = false
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async write(path: string, data: string | Uint8Array, options?: WriteOptions): Promise<Stat> {
        if (!raced) {
          raced = true
          await base.write(SETTINGS_PATH, '{"review":{"newPerDay":9}}')
        }
        return base.write(path, data, options)
      },
    }
    await writeNavigation(fs, [{ area: 'tasks', hidden: true }])
    expect(await settings(base)).toEqual({
      review: { newPerDay: 9 },
      navigation: { items: [{ area: 'tasks', hidden: true }] },
    })
  })
})
