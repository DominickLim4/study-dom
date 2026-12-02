import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, WriteOptions } from '@/platform/types'
import {
  MUSIC_LIMITS,
  changeMusicLibrary,
  cleanMusicName,
  isMusicLibraryError,
  musicItemOf,
  musicKey,
  readMusicLibrary,
  sourceOf,
  type MusicItem,
} from './music'
import { SETTINGS_PATH, readReviewSettings } from './settings'

const PLAYLIST = '37i9dQZF1DXcBWIGoYBM5M'
const ALBUM = '4aawyAB9vmqN3uQ7FjRGTy'
const VIDEO = 'M7lc1UVf-VE'
const YT_LIST = 'PLabcdefghij_KLMNOP-123'

const focus: MusicItem = { name: 'Foco', provider: 'spotify', kind: 'playlist', id: PLAYLIST }
const album: MusicItem = { name: 'Álbum', provider: 'spotify', kind: 'album', id: ALBUM }
const video: MusicItem = { name: 'Vídeo', provider: 'youtube', kind: 'video', id: VIDEO }

async function fileOf(fs: VaultFS): Promise<unknown> {
  return JSON.parse((await fs.readText(SETTINGS_PATH)).text)
}

async function withSettings(value: unknown): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(SETTINGS_PATH, typeof value === 'string' ? value : JSON.stringify(value))
  return fs
}

describe('music sources', () => {
  it.each([
    [{ provider: 'spotify', kind: 'playlist', id: PLAYLIST }, true],
    [{ provider: 'spotify', kind: 'show', id: PLAYLIST }, true],
    [{ provider: 'youtube', kind: 'video', id: VIDEO }, true],
    [{ provider: 'youtube', kind: 'playlist', id: YT_LIST }, true],
    [{ provider: 'spotify', kind: 'video', id: PLAYLIST }, false],
    [{ provider: 'youtube', kind: 'album', id: VIDEO }, false],
    [{ provider: 'soundcloud', kind: 'playlist', id: PLAYLIST }, false],
    [{ provider: 'spotify', kind: 'playlist', id: `${PLAYLIST}x` }, false],
    [{ provider: 'spotify', kind: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5/' }, false],
    [{ provider: 'youtube', kind: 'video', id: 'M7lc1UVf-V' }, false],
    [{ provider: 'youtube', kind: 'video', id: 'M7lc1UVf-V"' }, false],
    [{ provider: 'youtube', kind: 'playlist', id: 'WL' }, false],
    [{ provider: 'youtube', kind: 'playlist', id: 'PL/../../x' }, false],
    [{ provider: 'youtube', kind: 'playlist', id: 'x'.repeat(65) }, false],
    [{ provider: 'youtube', kind: 'video', id: 42 }, false],
    [null, false],
    ['spotify', false],
  ])('%j is a valid source: %s', (value, valid) => {
    expect(sourceOf(value) !== null).toBe(valid)
  })

  it('keeps only the source fields', () => {
    expect(
      sourceOf({ provider: 'youtube', kind: 'video', id: VIDEO, url: 'javascript:1' }),
    ).toEqual({ provider: 'youtube', kind: 'video', id: VIDEO })
  })

  it('cleans names: hidden characters, spaces, length', () => {
    expect(cleanMusicName('  Lo-fi \n para   estudar ')).toBe('Lo-fi para estudar')
    expect(cleanMusicName('a\u202eb\u0000c')).toBe('a b c')
    expect(cleanMusicName('   ')).toBeNull()
    expect(cleanMusicName('x'.repeat(MUSIC_LIMITS.name))).toHaveLength(MUSIC_LIMITS.name)
    expect(cleanMusicName('x'.repeat(MUSIC_LIMITS.name + 1))).toBeNull()
    expect(musicItemOf({ ...focus, name: ' Foco' })).toBeNull()
    expect(musicItemOf(focus)).toEqual(focus)
  })
})

describe('the saved music list', () => {
  it('reads an empty list when the file or the key is absent', async () => {
    const empty = { items: [], skipped: 0, unreadable: false }
    expect(await readMusicLibrary(createMemoryVaultFS())).toEqual(empty)
    expect(await readMusicLibrary(await withSettings({ review: { newPerDay: 3 } }))).toEqual(empty)
    expect(await readMusicLibrary(await withSettings({ music: { items: 'no' } }))).toEqual(empty)
    expect(await readMusicLibrary(await withSettings({ music: [] }))).toEqual(empty)
  })

  it('skips invalid, repeated and excess entries, and counts them', async () => {
    const fs = await withSettings({
      music: {
        items: [
          focus,
          { ...album, id: 'not-an-id' },
          { ...focus, name: 'De novo' },
          'text',
          video,
          { ...video, provider: 'vimeo' },
        ],
      },
    })
    expect(await readMusicLibrary(fs)).toEqual({
      items: [focus, video],
      skipped: 4,
      unreadable: false,
    })
  })

  it('shows at most the cap and refuses to add past it', async () => {
    const many = Array.from({ length: MUSIC_LIMITS.items + 3 }, (_, n) => ({
      name: `Vídeo ${String(n)}`,
      provider: 'youtube',
      kind: 'playlist',
      id: `PL${String(n).padStart(10, '0')}`,
    }))
    const fs = await withSettings({ music: { items: many } })
    const library = await readMusicLibrary(fs)
    expect(library.items).toHaveLength(MUSIC_LIMITS.items)
    expect(library.skipped).toBe(3)
    await expect(changeMusicLibrary(fs, { op: 'add', item: video })).rejects.toSatisfy((error) =>
      isMusicLibraryError(error, 'full'),
    )
  })

  it('adds, renames, moves and removes, keeping what it does not know in place', async () => {
    const fs = await withSettings({
      review: { newPerDay: 4 },
      editor: { width: 70 },
      music: { volume: 3, items: [focus, { broken: true }, { ...album, extra: 'kept' }] },
    })

    await changeMusicLibrary(fs, { op: 'add', item: video })
    await changeMusicLibrary(fs, { op: 'rename', key: musicKey(album), name: '  Disco  ' })
    let library = await changeMusicLibrary(fs, { op: 'move', key: musicKey(video), to: 0 })
    expect(library.items.map((item) => item.name)).toEqual(['Vídeo', 'Foco', 'Disco'])
    expect(library.skipped).toBe(1)
    expect(await fileOf(fs)).toEqual({
      review: { newPerDay: 4 },
      editor: { width: 70 },
      music: {
        volume: 3,
        items: [video, { broken: true }, focus, { ...album, name: 'Disco', extra: 'kept' }],
      },
    })

    library = await changeMusicLibrary(fs, { op: 'move', key: musicKey(video), to: 99 })
    expect(library.items.map((item) => item.name)).toEqual(['Foco', 'Disco', 'Vídeo'])
    library = await changeMusicLibrary(fs, { op: 'remove', key: musicKey(focus) })
    expect(library.items.map((item) => item.name)).toEqual(['Disco', 'Vídeo'])
    expect((await fileOf(fs)) as { music: { items: unknown[] } }).toMatchObject({
      music: { items: [{ broken: true }, { name: 'Disco' }, { name: 'Vídeo' }] },
    })
    expect(await readReviewSettings(fs)).toMatchObject({ newPerDay: 4 })
  })

  it('refuses duplicates, invalid items and names, and unknown keys', async () => {
    const fs = createMemoryVaultFS()
    await changeMusicLibrary(fs, { op: 'add', item: focus })
    const code = (promise: Promise<unknown>) =>
      promise.then(
        () => 'written',
        (error: unknown) => (isMusicLibraryError(error) ? error.code : 'other'),
      )
    expect(await code(changeMusicLibrary(fs, { op: 'add', item: { ...focus, name: 'B' } }))).toBe(
      'duplicate',
    )
    expect(
      await code(changeMusicLibrary(fs, { op: 'add', item: { ...album, id: `${ALBUM}?x=1` } })),
    ).toBe('invalid')
    expect(await code(changeMusicLibrary(fs, { op: 'add', item: { ...album, name: ' ' } }))).toBe(
      'invalid',
    )
    expect(
      await code(changeMusicLibrary(fs, { op: 'rename', key: musicKey(focus), name: '' })),
    ).toBe('invalid')
    expect(await code(changeMusicLibrary(fs, { op: 'remove', key: musicKey(album) }))).toBe(
      'not-found',
    )
    expect((await readMusicLibrary(fs)).items).toEqual([focus])
  })

  it('never writes over a settings file it cannot read', async () => {
    const fs = await withSettings('{ "review": ')
    expect(await readMusicLibrary(fs)).toEqual({ items: [], skipped: 0, unreadable: true })
    await expect(changeMusicLibrary(fs, { op: 'add', item: focus })).rejects.toSatisfy((error) =>
      isMusicLibraryError(error, 'unreadable'),
    )
    expect((await fs.readText(SETTINGS_PATH)).text).toBe('{ "review": ')
  })

  it('writes over the version it read, and reapplies over a change made meanwhile', async () => {
    const base = await withSettings({ music: { items: [focus] } })
    const conditions: (WriteOptions | undefined)[] = []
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
      async write(path, data, opts) {
        conditions.push(opts)
        if (!raced) {
          // Another device adds an item between the read and this write.
          raced = true
          await base.write(SETTINGS_PATH, JSON.stringify({ music: { items: [focus, album] } }))
        }
        return base.write(path, data, opts)
      },
    }

    const library = await changeMusicLibrary(fs, { op: 'add', item: video })

    expect(conditions).toHaveLength(2)
    expect(conditions.every((opts) => opts?.ifUnchanged !== undefined)).toBe(true)
    expect(library.items).toEqual([focus, album, video])
  })
})
