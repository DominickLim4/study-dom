import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, WriteOptions } from '@/platform/types'
import { createIndex, whenIdle } from './indexer/core'
import { createMemoryIndexCache } from './indexer/memory-cache'
import { analyzeNote, parseRecord } from './indexer/record'
import type { VaultIndexHandle } from './indexer/types'
import {
  ROADMAP_CATEGORY_LIMITS,
  changeRoadmapCategories,
  groupByRoadmapCategory,
  isRoadmapCategoryError,
  parseRoadmapCategory,
  readRoadmapCategories,
  removeRoadmapCategory,
  renameRoadmapCategory,
  roadmapCategoryKey,
  roadmapCategoryOf,
  withRoadmapCategory,
  writeRoadmapCategory,
} from './roadmap-categories'
import { SETTINGS_PATH } from './settings'

const roadmap = (extra = '', title = 'Python') =>
  `---\ntype: track\nid: R-${title}\ntitle: ${title}\n${extra}---\nDo zero.\n\n## Começo\n\n- Variáveis\n`

async function withSettings(value: unknown): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(SETTINGS_PATH, typeof value === 'string' ? value : JSON.stringify(value))
  return fs
}

async function settingsOf(fs: VaultFS): Promise<unknown> {
  return JSON.parse((await fs.readText(SETTINGS_PATH)).text)
}

/** A file system whose first read of `path` is followed by a change made elsewhere. */
function racing(base: VaultFS, path: string, changed: string): VaultFS {
  let raced = false
  return {
    list: (dir, opts) => base.list(dir, opts),
    stat: (at) => base.stat(at),
    readText: async (at) => {
      const read = await base.readText(at)
      if (!raced && at === path) {
        raced = true
        await base.write(at, changed)
      }
      return read
    },
    readBytes: (at) => base.readBytes(at),
    write: (at, data, opts) => base.write(at, data, opts),
    rename: (from, to) => base.rename(from, to),
    remove: (at) => base.remove(at),
    watch: (onChange) => base.watch(onChange),
  }
}

async function code(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    return isRoadmapCategoryError(error) ? error.code : String(error)
  }
}

describe('roadmap category: a name', () => {
  it('is one name, spaces cleaned, compared without case', () => {
    expect(parseRoadmapCategory('  Linguagens   de programação ')).toBe('Linguagens de programação')
    expect(parseRoadmapCategory('C++')).toBe('C++')
    expect(roadmapCategoryKey('Linguagens')).toBe(roadmapCategoryKey('LINGUAGENS'))
  })

  it('refuses levels and what is not a name', () => {
    for (const value of ['Backend/Python', '/x', '', '  ', 'x'.repeat(61), '<b>', 3, null, ['a']]) {
      expect(parseRoadmapCategory(value), JSON.stringify(value)).toBeNull()
    }
  })

  it('is read from the frontmatter of a roadmap', () => {
    expect(roadmapCategoryOf(roadmap('category: Linguagens\n'))).toBe('Linguagens')
    expect(roadmapCategoryOf(roadmap('category: "Front/Back"\n'))).toBeNull()
    expect(roadmapCategoryOf(roadmap())).toBeNull()
  })
})

describe('roadmap category: the line in the file', () => {
  it('changes only the category line', () => {
    const set = withRoadmapCategory(roadmap(), 'Linguagens')
    expect(set).toEqual({ ok: true, changed: true, text: roadmap('category: "Linguagens"\n') })
    const removed = withRoadmapCategory(roadmap('category: "Linguagens"\n'), null)
    expect(removed).toEqual({ ok: true, changed: true, text: roadmap() })
  })

  it('writes against the file read, and only for a roadmap', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('tracks/Python.md', roadmap('# mine\n'))
    expect(await writeRoadmapCategory(fs, 'tracks/Python.md', ' Linguagens ')).toEqual({
      ok: true,
      changed: true,
    })
    expect((await fs.readText('tracks/Python.md')).text).toBe(
      roadmap('# mine\ncategory: "Linguagens"\n'),
    )
    expect(await writeRoadmapCategory(fs, 'tracks/Python.md', 'Linguagens')).toEqual({
      ok: true,
      changed: false,
    })
    expect(await writeRoadmapCategory(fs, 'tracks/Nada.md', 'X')).toEqual({
      ok: false,
      reason: 'not-found',
    })
    await expect(writeRoadmapCategory(fs, 'notes/x.md', 'X')).rejects.toThrow(TypeError)
    await expect(writeRoadmapCategory(fs, 'tracks/Python.md', 'A/B')).rejects.toThrow(TypeError)
  })

  it('refuses a frontmatter it cannot edit line by line', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('tracks/X.md', '---\ncategory:\n  - a\n---\nTexto.\n')
    expect(await writeRoadmapCategory(fs, 'tracks/X.md', 'B')).toEqual({
      ok: false,
      reason: 'refused',
    })
  })

  it('never writes over a file changed after it was read', async () => {
    const base = createMemoryVaultFS()
    await base.write('tracks/Python.md', roadmap())
    const elsewhere = roadmap('level: x\n')
    const fs = racing(base, 'tracks/Python.md', elsewhere)
    expect(await writeRoadmapCategory(fs, 'tracks/Python.md', 'Linguagens')).toEqual({
      ok: false,
      reason: 'changed',
    })
    expect((await base.readText('tracks/Python.md')).text).toBe(elsewhere)
  })

  it('with `expect`, moves only a roadmap still in that category', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('tracks/A.md', roadmap('category: Outra\n'))
    expect(await writeRoadmapCategory(fs, 'tracks/A.md', 'B', { expect: 'Linguagens' })).toEqual({
      ok: false,
      reason: 'changed',
    })
    expect(await writeRoadmapCategory(fs, 'tracks/A.md', 'B', { expect: null })).toEqual({
      ok: false,
      reason: 'changed',
    })
    expect(await writeRoadmapCategory(fs, 'tracks/A.md', 'B', { expect: 'outra' })).toEqual({
      ok: true,
      changed: true,
    })
    await fs.write('tracks/C.md', roadmap())
    expect(await writeRoadmapCategory(fs, 'tracks/C.md', 'B', { expect: null })).toEqual({
      ok: true,
      changed: true,
    })
  })
})

describe('roadmap categories: the list in the settings', () => {
  it('reads as empty without a file, and skips what is not a name', async () => {
    expect(await readRoadmapCategories(createMemoryVaultFS())).toEqual({
      names: [],
      unreadable: false,
    })
    for (const value of [{ roadmaps: 3 }, { roadmaps: { categories: 'x' } }, [], 'null']) {
      const fs = await withSettings(value)
      expect((await readRoadmapCategories(fs)).names, JSON.stringify(value)).toEqual([])
    }
    const fs = await withSettings({
      roadmaps: { categories: ['Linguagens', 7, 'A/B', ' Sobra ', 'linguagens', 'Carreira'] },
    })
    expect(await readRoadmapCategories(fs)).toEqual({
      names: ['Linguagens', 'Carreira'],
      unreadable: false,
    })
  })

  it('adds, renames, removes and orders, keeping every other key and skipped entry', async () => {
    const fs = await withSettings({
      review: { newPerDay: 30 },
      music: { items: [] },
      future: [1, 2],
      roadmaps: { categories: ['Linguagens', 42], collapsed: 'other key' },
    })
    expect(await changeRoadmapCategories(fs, { op: 'add', name: ' Carreira ' })).toEqual({
      names: ['Linguagens', 'Carreira'],
      unreadable: false,
    })
    await changeRoadmapCategories(fs, { op: 'add', name: 'Ferramentas' })
    await changeRoadmapCategories(fs, { op: 'rename', from: 'linguagens', to: 'Línguas' })
    await changeRoadmapCategories(fs, { op: 'remove', name: 'CARREIRA' })
    await changeRoadmapCategories(fs, { op: 'order', names: ['Ferramentas', 'Nova'] })
    expect(await settingsOf(fs)).toEqual({
      review: { newPerDay: 30 },
      music: { items: [] },
      future: [1, 2],
      roadmaps: { categories: ['Ferramentas', 'Nova', 'Línguas', 42], collapsed: 'other key' },
    })
  })

  it('renames a name only roadmaps use as nothing in the list; a case change is a rename', async () => {
    const fs = await withSettings({ roadmaps: { categories: ['Linguagens'] } })
    expect((await changeRoadmapCategories(fs, { op: 'rename', from: 'X', to: 'Y' })).names).toEqual(
      ['Linguagens'],
    )
    expect(
      (await changeRoadmapCategories(fs, { op: 'rename', from: 'Linguagens', to: 'linguagens' }))
        .names,
    ).toEqual(['linguagens'])
  })

  it('refuses a wrong name, a repeated one and a full list, writing nothing', async () => {
    const fs = await withSettings({ roadmaps: { categories: ['Linguagens', 'Carreira'] } })
    const before = await settingsOf(fs)
    expect(await code(changeRoadmapCategories(fs, { op: 'add', name: 'linguagens' }))).toBe(
      'duplicate',
    )
    expect(await code(changeRoadmapCategories(fs, { op: 'add', name: 'A/B' }))).toBe('invalid')
    expect(
      await code(changeRoadmapCategories(fs, { op: 'rename', from: 'Carreira', to: 'LINGUAGENS' })),
    ).toBe('duplicate')
    expect(
      await code(changeRoadmapCategories(fs, { op: 'rename', from: 'Carreira', to: '' })),
    ).toBe('invalid')
    expect(await code(changeRoadmapCategories(fs, { op: 'order', names: ['a/b'] }))).toBe('invalid')
    expect(await settingsOf(fs)).toEqual(before)

    const many = Array.from(
      { length: ROADMAP_CATEGORY_LIMITS.maxListed },
      (_, i) => `C ${String(i)}`,
    )
    const full = await withSettings({ roadmaps: { categories: many } })
    expect(await code(changeRoadmapCategories(full, { op: 'add', name: 'Mais' }))).toBe('full')
    expect(await code(changeRoadmapCategories(full, { op: 'order', names: ['Mais'] }))).toBe('full')
  })

  it('never writes over a settings file it cannot read', async () => {
    const fs = await withSettings('{ "review": ')
    expect(await readRoadmapCategories(fs)).toEqual({ names: [], unreadable: true })
    expect(await code(changeRoadmapCategories(fs, { op: 'add', name: 'X' }))).toBe('unreadable')
    expect((await fs.readText(SETTINGS_PATH)).text).toBe('{ "review": ')
  })

  it('writes over the version it read, and reapplies over a change made meanwhile', async () => {
    const base = await withSettings({ roadmaps: { categories: ['A'] } })
    const conditions: (WriteOptions | undefined)[] = []
    let raced = false
    const fs: VaultFS = {
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async write(path, data, opts) {
        conditions.push(opts)
        if (!raced) {
          raced = true
          await base.write(SETTINGS_PATH, JSON.stringify({ roadmaps: { categories: ['A', 'B'] } }))
        }
        return base.write(path, data, opts)
      },
    }
    expect((await changeRoadmapCategories(fs, { op: 'order', names: ['C', 'A'] })).names).toEqual([
      'C',
      'A',
      'B',
    ])
    expect(conditions).toHaveLength(2)
    expect(conditions.every((opts) => opts?.ifUnchanged !== undefined)).toBe(true)
  })
})

describe('roadmap categories: renaming and removing with the roadmaps', () => {
  async function vault(): Promise<VaultFS> {
    const fs = await withSettings({ other: true, roadmaps: { categories: ['Linguagens', 'X'] } })
    await fs.write('tracks/Python.md', roadmap('category: Linguagens\n'))
    await fs.write('tracks/Go.md', roadmap('category: "linguagens"\n', 'Go'))
    await fs.write('tracks/Moved.md', roadmap('category: Outra\n', 'Moved'))
    return fs
  }
  const paths = ['tracks/Python.md', 'tracks/Go.md', 'tracks/Moved.md', 'tracks/Gone.md']

  it('renames the list entry and each roadmap still in it, and reports the others', async () => {
    const fs = await vault()
    const result = await renameRoadmapCategory(fs, paths, 'Linguagens', 'Línguas')
    expect(result.list.names).toEqual(['Línguas', 'X'])
    expect(result.failed).toEqual([
      { path: 'tracks/Moved.md', reason: 'changed' },
      { path: 'tracks/Gone.md', reason: 'not-found' },
    ])
    expect(roadmapCategoryOf((await fs.readText('tracks/Python.md')).text)).toBe('Línguas')
    expect(roadmapCategoryOf((await fs.readText('tracks/Go.md')).text)).toBe('Línguas')
    expect(roadmapCategoryOf((await fs.readText('tracks/Moved.md')).text)).toBe('Outra')
    expect(await settingsOf(fs)).toEqual({
      other: true,
      roadmaps: { categories: ['Línguas', 'X'] },
    })
  })

  it('reports a roadmap changed elsewhere while it was being renamed, writing nothing over it', async () => {
    const base = await vault()
    const elsewhere = roadmap('category: Linguagens\nlevel: 2\n')
    const fs = racing(base, 'tracks/Python.md', elsewhere)
    const result = await renameRoadmapCategory(fs, ['tracks/Python.md'], 'Linguagens', 'L')
    expect(result.failed).toEqual([{ path: 'tracks/Python.md', reason: 'changed' }])
    expect((await base.readText('tracks/Python.md')).text).toBe(elsewhere)
  })

  it('refuses a name already taken before touching any roadmap', async () => {
    const fs = await vault()
    expect(await code(renameRoadmapCategory(fs, paths, 'Linguagens', 'x'))).toBe('duplicate')
    expect(roadmapCategoryOf((await fs.readText('tracks/Python.md')).text)).toBe('Linguagens')
  })

  it('removes the category: its roadmaps go without one, none is removed', async () => {
    const fs = await vault()
    const result = await removeRoadmapCategory(fs, paths.slice(0, 3), 'LINGUAGENS')
    expect(result.list.names).toEqual(['X'])
    expect(result.failed).toEqual([{ path: 'tracks/Moved.md', reason: 'changed' }])
    expect((await fs.readText('tracks/Python.md')).text).toBe(roadmap())
    expect(roadmapCategoryOf((await fs.readText('tracks/Go.md')).text)).toBeNull()
  })
})

describe('roadmap categories: grouping', () => {
  const item = (title: string, category?: string) =>
    category === undefined ? { title } : { title, category }
  const items = [
    item('Python', 'Linguagens'),
    item('Sem'),
    item('Entrevistas', 'carreira'),
    item('Go', 'linguagens'),
    item('Docker', 'Ferramentas'),
    item('Bash', 'Automação'),
    item('Outro'),
  ]

  it('shows the listed in their order (empty ones too), then the others by name', () => {
    const { sections, uncategorized } = groupByRoadmapCategory(items, (entry) => entry.category, [
      'Vazia',
      'Linguagens',
      'Carreira',
      'vazia',
    ])
    expect(
      sections.map((section) => [section.name, section.listed, section.items.map((i) => i.title)]),
    ).toEqual([
      ['Vazia', true, []],
      ['Linguagens', true, ['Python', 'Go']],
      ['Carreira', true, ['Entrevistas']],
      ['Automação', false, ['Bash']],
      ['Ferramentas', false, ['Docker']],
    ])
    expect(uncategorized.map((entry) => entry.title)).toEqual(['Sem', 'Outro'])
  })

  it('has no sections without categories', () => {
    const { sections, uncategorized } = groupByRoadmapCategory([item('A')], () => undefined, [])
    expect(sections).toEqual([])
    expect(uncategorized).toHaveLength(1)
  })
})

describe('roadmap categories: the index', () => {
  const open: VaultIndexHandle[] = []
  afterEach(() => {
    for (const index of open.splice(0)) index.dispose()
  })

  it('reads the category of each roadmap; a wrong one is an issue', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('tracks/Python.md', roadmap('category: " Linguagens "\n'))
    await fs.write('tracks/Go.md', roadmap('category: Backend/Go\n', 'Go'))
    await fs.write('tracks/Sem.md', roadmap('', 'Sem'))
    const index = createIndex(fs, '01JE5Z1AXRQ2N4V6B8D0F2H4K6', createMemoryIndexCache(), {
      settleMs: 0,
      maxSettleMs: 0,
      saveDelayMs: 0,
      retryDelayMs: 5,
      progressIntervalMs: 0,
    })
    open.push(index)
    await whenIdle(index)
    const tracks = await index.tracks()
    const by = new Map(tracks.map((track) => [track.title, track]))
    expect(by.get('Python')?.category).toBe('Linguagens')
    expect(by.get('Go')?.category).toBeUndefined()
    expect(by.get('Go')?.issues).toContainEqual({
      field: 'category',
      message: 'not a category name',
    })
    expect(by.get('Sem')).not.toHaveProperty('category')
  })

  it('keeps the category through the cache', () => {
    const record = analyzeNote(
      roadmap('category: Linguagens\n'),
      { size: 1, mtime: 1 },
      {
        track: true,
      },
    )
    expect(record.track?.category).toBe('Linguagens')
    const back = parseRecord(JSON.parse(JSON.stringify(record)))
    expect(back?.track?.category).toBe('Linguagens')
  })
})
