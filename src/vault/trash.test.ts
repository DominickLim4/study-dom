import { decodeTime } from 'ulid'
import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { expectUntouched, files, twoTabs, withHooks } from './testing/fs-helpers'
import {
  TRASH_DIR,
  discardTrashItem,
  emptyTrash,
  keepPreviousVersion,
  listTrash,
  moveToTrash,
  restoreFromTrash,
  type TrashItem,
} from './trash'

const first = new Date('2026-12-01T10:00:00.000Z')
const second = new Date('2026-12-01T11:00:00.000Z')
const ORPHAN_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'

async function vault(contents: Record<VaultPath, string>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  return fs
}

function outsideTrash(all: Record<VaultPath, string>): Record<VaultPath, string> {
  return Object.fromEntries(Object.entries(all).filter(([path]) => !path.startsWith('.studydom/')))
}

describe('moveToTrash', () => {
  it('moves a file under .studydom/trash/<id>/files/, keeping its path, with a manifest', async () => {
    const fs = await vault({ 'notes/a.md': 'conteúdo\n', 'outra.md': 'x' })

    const item = await moveToTrash(fs, 'notes/a.md', first)

    expect(item).toEqual<TrashItem>({
      id: item.id,
      originalPath: 'notes/a.md',
      deletedAt: '2026-12-01T10:00:00.000Z',
      kind: 'file',
    })
    expect(decodeTime(item.id)).toBe(first.getTime())
    expect(TRASH_DIR).toBe('.studydom/trash')
    const all = await files(fs)
    expect(outsideTrash(all)).toEqual({ 'outra.md': 'x' })
    expect(all[`.studydom/trash/${item.id}/files/notes/a.md`]).toBe('conteúdo\n')
    expect(JSON.parse(all[`.studydom/trash/${item.id}/manifest.json`] ?? '')).toEqual({
      v: 1,
      ...item,
    })
  })

  it("keeps a folder's place in the tree with the item, for a restore later", async () => {
    const fs = await vault({ 'notes/Física/a.md': 'a', 'notes/Cálculo/b.md': 'b' })

    const kept = await moveToTrash(fs, 'notes/Física', first, {
      placement: { section: 'fac', index: 1 },
    })
    const loose = await moveToTrash(fs, 'notes/Cálculo', second, {
      placement: { section: null, index: 0 },
    })

    expect(kept.placement).toEqual({ section: 'fac', index: 1 })
    const listed = await listTrash(fs)
    expect(listed.find((item) => item.id === kept.id)?.placement).toEqual({
      section: 'fac',
      index: 1,
    })
    expect(listed.find((item) => item.id === loose.id)?.placement).toEqual({
      section: null,
      index: 0,
    })
  })

  it('reads a manifest written before places were kept, and one with a place it cannot use', async () => {
    const fs = await vault({ 'notes/Física/a.md': 'a', 'notes/Cálculo/b.md': 'b' })
    const old = await moveToTrash(fs, 'notes/Física', first)
    const odd = await moveToTrash(fs, 'notes/Cálculo', second)
    const manifest = `.studydom/trash/${odd.id}/manifest.json`
    const written = JSON.parse((await fs.readText(manifest)).text) as Record<string, unknown>
    await fs.write(
      manifest,
      JSON.stringify({ ...written, placement: { section: 7, index: -2 }, extra: true }),
    )

    const listed = await listTrash(fs)
    expect(listed).toEqual([odd, old])
    expect(listed.every((item) => !('placement' in item))).toBe(true)
  })

  it('moves a folder with everything in it', async () => {
    const fs = await vault({ 'pasta/a.md': 'a', 'pasta/sub/b.md': 'b' })

    const item = await moveToTrash(fs, 'pasta', first)

    expect(item.kind).toBe('dir')
    expect(await fs.stat('pasta')).toBeNull()
    expect(await files(fs)).toMatchObject({
      [`.studydom/trash/${item.id}/files/pasta/a.md`]: 'a',
      [`.studydom/trash/${item.id}/files/pasta/sub/b.md`]: 'b',
    })
  })

  it('does not rewrite links to the deleted note', async () => {
    const fs = await vault({ 'a.md': 'a', 'ref.md': '[[a]] e ![[a]]\n' })

    await moveToTrash(fs, 'a.md', first)

    expect((await fs.readText('ref.md')).text).toBe('[[a]] e ![[a]]\n')
  })

  it('refuses the root, the metadata folder, anything inside it, and a missing path', async () => {
    const fs = await vault({ '.studydom/vault.json': '{}', 'a.md': 'a' })

    await expectUntouched(fs, async () => {
      await expectVaultFsError(moveToTrash(fs, '', first), 'invalid-path')
      await expectVaultFsError(moveToTrash(fs, '.studydom', first), 'invalid-path')
      await expectVaultFsError(moveToTrash(fs, '.studydom/vault.json', first), 'invalid-path')
      await expectVaultFsError(moveToTrash(fs, 'nada.md', first), 'not-found')
      await expectVaultFsError(moveToTrash(fs, 'nada/a.md', first), 'not-found')
    })
  })

  it('trashes the stored spelling of a path given in another case', async () => {
    const fs = await vault({ 'notes/Nota.md': 'n' })

    const item = await moveToTrash(fs, 'notes/nota.md', first)

    expect(item.originalPath).toBe('notes/Nota.md')
    expect(await restoreFromTrash(fs, item.id)).toBe('notes/Nota.md')
  })

  it('still returns a usable item when the manifest cannot be written', async () => {
    const base = await vault({ 'a.md': 'a' })
    const fs = withHooks(base, {
      beforeWrite: (path) => {
        if (path.endsWith('manifest.json')) throw new VaultFsError('quota', path)
      },
    })

    const item = await moveToTrash(fs, 'a.md', first)

    expect(await listTrash(base)).toEqual([item])
    expect(await restoreFromTrash(base, item.id)).toBe('a.md')
  })
})

describe('listTrash', () => {
  it('is empty when nothing was ever deleted', async () => {
    expect(await listTrash(createMemoryVaultFS())).toEqual([])
  })

  it('lists items newest first and reads them without writing', async () => {
    const fs = await vault({ 'a.md': 'a', 'b.md': 'b' })
    const older = await moveToTrash(fs, 'a.md', first)
    const newer = await moveToTrash(fs, 'b.md', second)

    expect(await expectUntouched(fs, () => listTrash(fs))).toEqual([newer, older])
  })

  it('shows an item whose manifest is missing, from where its payload sits', async () => {
    const fs = await vault({
      [`.studydom/trash/${ORPHAN_ID}/files/notes/sub/a.md`]: 'a',
      'b.md': 'b',
    })
    const intact = await moveToTrash(fs, 'b.md', second)

    expect(await listTrash(fs)).toEqual([
      intact,
      {
        id: ORPHAN_ID,
        originalPath: 'notes/sub/a.md',
        deletedAt: new Date(decodeTime(ORPHAN_ID)).toISOString(),
        kind: 'file',
      },
    ])
  })

  it.each([
    ['not JSON', '{ quebrado'],
    ['another schema', '{"v":1,"id":"x"}'],
    [
      'a newer version',
      '{"v":2,"originalPath":"a.md","deletedAt":"2026-12-01T10:00:00Z","kind":"file"}',
    ],
    [
      'a path that is not where the payload is',
      '{"v":1,"id":"x","originalPath":"outro.md","deletedAt":"2026-12-01T10:00:00Z","kind":"file"}',
    ],
    [
      'an invalid path',
      '{"v":1,"id":"x","originalPath":"../a.md","deletedAt":"2026-12-01T10:00:00Z","kind":"file"}',
    ],
    [
      'the wrong kind',
      '{"v":1,"id":"x","originalPath":"notes/a.md","deletedAt":"2026-12-01T10:00:00Z","kind":"dir"}',
    ],
  ])('shows an item whose manifest is %s, without deleting anything', async (_name, manifest) => {
    const fs = await vault({
      [`.studydom/trash/${ORPHAN_ID}/manifest.json`]: manifest,
      [`.studydom/trash/${ORPHAN_ID}/files/notes/a.md`]: 'a',
    })

    const items = await expectUntouched(fs, () => listTrash(fs))

    expect(items).toEqual([
      {
        id: ORPHAN_ID,
        originalPath: 'notes/a.md',
        deletedAt: new Date(decodeTime(ORPHAN_ID)).toISOString(),
        kind: 'file',
      },
    ])
    expect(await restoreFromTrash(fs, ORPHAN_ID)).toBe('notes/a.md')
  })

  it('shows a manifest that is not UTF-8 as missing', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(`.studydom/trash/${ORPHAN_ID}/manifest.json`, new Uint8Array([0xff, 0xfe]))
    await fs.write(`.studydom/trash/${ORPHAN_ID}/files/a.md`, 'a')

    expect(await listTrash(fs)).toMatchObject([{ id: ORPHAN_ID, originalPath: 'a.md' }])
  })

  it('works out a folder from a payload without manifest', async () => {
    const fs = await vault({
      [`.studydom/trash/${ORPHAN_ID}/files/pasta/a.md`]: 'a',
      [`.studydom/trash/${ORPHAN_ID}/files/pasta/b.md`]: 'b',
      '.studydom/trash/01JE5Z1AXRQ2N4V6B8D0F2H4K7/files/vazia/.keep': '',
    })

    expect(await listTrash(fs)).toMatchObject([
      { id: '01JE5Z1AXRQ2N4V6B8D0F2H4K7', originalPath: 'vazia', kind: 'dir' },
      { id: ORPHAN_ID, originalPath: 'pasta', kind: 'dir' },
    ])
  })

  it('dates an item whose folder name is not an id at the epoch, and lists it', async () => {
    const fs = await vault({ '.studydom/trash/copiado-à-mão/files/a.md': 'a' })

    expect(await listTrash(fs)).toEqual([
      {
        id: 'copiado-à-mão',
        originalPath: 'a.md',
        deletedAt: '1970-01-01T00:00:00.000Z',
        kind: 'file',
      },
    ])
  })

  it('leaves out, without deleting, what cannot be restored', async () => {
    const fs = await vault({
      '.studydom/trash/sem-conteudo/manifest.json': '{}',
      '.studydom/trash/solto.json': '{}',
      '.studydom/trash/dentro-do-meta/files/.studydom/vault.json': '{}',
      '.studydom/trash/varios/files/a.md': 'a',
      '.studydom/trash/varios/files/b.md': 'b',
    })

    expect(await expectUntouched(fs, () => listTrash(fs))).toEqual([])
    await expectVaultFsError(restoreFromTrash(fs, 'sem-conteudo'), 'not-found')
    await expectVaultFsError(restoreFromTrash(fs, 'dentro-do-meta'), 'not-found')
  })
})

describe('restoreFromTrash', () => {
  it('puts a file back where it was and removes the item', async () => {
    const fs = await vault({ 'notes/a.md': 'a\n' })
    const item = await moveToTrash(fs, 'notes/a.md', first)

    expect(await restoreFromTrash(fs, item.id)).toBe('notes/a.md')
    expect(await files(fs)).toEqual({ 'notes/a.md': 'a\n' })
    expect(await listTrash(fs)).toEqual([])
  })

  it('puts a folder back with everything in it, recreating its parent', async () => {
    const fs = await vault({ 'notes/pasta/a.md': 'a', 'notes/pasta/sub/b.md': 'b' })
    const item = await moveToTrash(fs, 'notes/pasta', first)

    expect(await restoreFromTrash(fs, item.id)).toBe('notes/pasta')
    expect(await files(fs)).toEqual({ 'notes/pasta/a.md': 'a', 'notes/pasta/sub/b.md': 'b' })
  })

  it('picks a free name when the place was taken meanwhile, never replacing anything', async () => {
    const fs = await vault({ 'notes/a.md': 'velha', 'pasta/x.md': 'x' })
    const file = await moveToTrash(fs, 'notes/a.md', first)
    const folder = await moveToTrash(fs, 'pasta', first)
    await fs.write('notes/A.md', 'nova')
    await fs.write('pasta/y.md', 'y')

    expect(await restoreFromTrash(fs, file.id)).toBe('notes/a 2.md')
    expect(await restoreFromTrash(fs, folder.id)).toBe('pasta 2')
    expect(await files(fs)).toEqual({
      'notes/A.md': 'nova',
      'notes/a 2.md': 'velha',
      'pasta/y.md': 'y',
      'pasta 2/x.md': 'x',
    })
  })

  it('restores two deletions of the same path side by side', async () => {
    const fs = await vault({ 'a.md': 'primeira' })
    const one = await moveToTrash(fs, 'a.md', first)
    await fs.write('a.md', 'segunda')
    const two = await moveToTrash(fs, 'a.md', second)

    await restoreFromTrash(fs, one.id)
    await restoreFromTrash(fs, two.id)

    expect(await files(fs)).toEqual({ 'a.md': 'primeira', 'a 2.md': 'segunda' })
  })

  it('throws not-found for an unknown or malformed id, writing nothing', async () => {
    const fs = await vault({ 'a.md': 'a' })
    await moveToTrash(fs, 'a.md', first)

    await expectUntouched(fs, async () => {
      await expectVaultFsError(restoreFromTrash(fs, ORPHAN_ID), 'not-found')
      await expectVaultFsError(restoreFromTrash(fs, '../a'), 'not-found')
      await expectVaultFsError(restoreFromTrash(fs, 'a/b'), 'not-found')
      await expectVaultFsError(restoreFromTrash(fs, ''), 'not-found')
    })
  })

  it('from two tabs at once, restores the item once', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())
    await tab1.write('a.md', 'a')
    const item = await moveToTrash(tab1, 'a.md', first)

    const results = await Promise.allSettled([
      restoreFromTrash(tab1, item.id),
      restoreFromTrash(tab2, item.id),
    ])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const failure = results.find((result) => result.status === 'rejected')
    expect((failure?.reason as VaultFsError).code).toBe('not-found')
    expect(await files(tab1)).toEqual({ 'a.md': 'a' })
  })
})

describe('discardTrashItem', () => {
  it('deletes one item for good and nothing else', async () => {
    const fs = await vault({ 'notes/a.md': 'a\n', 'notes/b.md': 'b\n' })
    const kept = await keepPreviousVersion(fs, 'notes/a.md', 'antiga\n', first)
    const other = await moveToTrash(fs, 'notes/b.md', second)
    await discardTrashItem(fs, kept.id)
    expect((await listTrash(fs)).map((item) => item.id)).toEqual([other.id])
    expect((await files(fs))['notes/a.md']).toBe('a\n')
  })

  it('does nothing for an id that is not an item, and never leaves the trash', async () => {
    const fs = await vault({ 'notes/a.md': 'a\n' })
    await discardTrashItem(fs, ORPHAN_ID)
    await discardTrashItem(fs, '..')
    await discardTrashItem(fs, '')
    expect(await files(fs)).toEqual({ 'notes/a.md': 'a\n' })
  })
})

describe('keepPreviousVersion', () => {
  it('keeps a copy of a version about to be replaced as a trash item, leaving the file', async () => {
    const fs = await vault({ 'courses/C/01-a.md': 'nova\n' })

    const item = await keepPreviousVersion(fs, 'courses/C/01-a.md', 'antiga\n', first)

    expect(item).toEqual<TrashItem>({
      id: item.id,
      originalPath: 'courses/C/01-a.md',
      deletedAt: '2026-12-01T10:00:00.000Z',
      kind: 'file',
    })
    const all = await files(fs)
    expect(all['courses/C/01-a.md']).toBe('nova\n')
    expect(all[`.studydom/trash/${item.id}/files/courses/C/01-a.md`]).toBe('antiga\n')
    expect(JSON.parse(all[`.studydom/trash/${item.id}/manifest.json`] ?? '')).toEqual({
      v: 1,
      ...item,
      replaced: true,
    })
    expect(await listTrash(fs)).toEqual([{ ...item, replaced: true }])
  })

  it('is listed as a previous version; a deletion, an old manifest and a false flag are not', async () => {
    const fs = await vault({ 'a.md': 'a', 'b.md': 'b', 'c.md': 'c', 'd.md': 'd' })
    const version = await keepPreviousVersion(fs, 'a.md', 'antes', first)
    const deleted = await moveToTrash(fs, 'b.md', first)
    // Manifests as an older app wrote them (no field), and one that says false.
    const old = await moveToTrash(fs, 'c.md', second)
    const notReplaced = await moveToTrash(fs, 'd.md', second)
    await fs.write(
      `.studydom/trash/${notReplaced.id}/manifest.json`,
      JSON.stringify({ v: 1, ...notReplaced, replaced: false }),
    )

    const listed = new Map((await listTrash(fs)).map((item) => [item.id, item]))
    expect(listed.get(version.id)?.replaced).toBe(true)
    for (const item of [deleted, old, notReplaced]) {
      expect(listed.get(item.id)).toEqual(item)
      expect(listed.get(item.id)).not.toHaveProperty('replaced')
    }
  })

  it('is restored by the app beside the current version, never over it', async () => {
    const fs = await vault({ 'tracks/Git.md': 'atual\n' })
    const item = await keepPreviousVersion(fs, 'tracks/Git.md', 'anterior\n', first)

    expect(await restoreFromTrash(fs, item.id)).toBe('tracks/Git 2.md')

    expect(outsideTrash(await files(fs))).toEqual({
      'tracks/Git.md': 'atual\n',
      'tracks/Git 2.md': 'anterior\n',
    })
  })

  it('refuses the root and the metadata folder, writing nothing', async () => {
    const fs = await vault({ 'a.md': 'a' })
    for (const path of ['', '.studydom/settings.json']) {
      await expectUntouched(fs, () =>
        expectVaultFsError(keepPreviousVersion(fs, path, 'x', first), 'invalid-path'),
      )
    }
  })
})

describe('emptyTrash', () => {
  it('deletes every item for good and leaves the rest of the vault', async () => {
    const fs = await vault({ 'a.md': 'a', 'b.md': 'b', '.studydom/vault.json': '{}' })
    await moveToTrash(fs, 'a.md', first)

    await emptyTrash(fs)

    expect(await files(fs)).toEqual({ '.studydom/vault.json': '{}', 'b.md': 'b' })
    expect(await listTrash(fs)).toEqual([])
  })

  it('does nothing when the trash does not exist', async () => {
    const fs = await vault({ 'a.md': 'a' })

    await expectUntouched(fs, () => emptyTrash(fs))
  })

  it('passes on storage errors', async () => {
    const base = await vault({ 'a.md': 'a' })
    await moveToTrash(base, 'a.md', first)
    const fs = withHooks(base, {
      beforeRemove: () => {
        throw new VaultFsError('io', TRASH_DIR)
      },
    })

    await expectVaultFsError(emptyTrash(fs), 'io')
  })
})

describe('interruptions', () => {
  it('a deletion cut after the move leaves an item the trash still lists and restores', async () => {
    const base = await vault({ 'notes/a.md': 'a' })
    const fs = withHooks(base, {
      beforeWrite: (path) => {
        if (path.endsWith('manifest.json')) throw new Error('the tab was closed')
      },
    })

    await expect(moveToTrash(fs, 'notes/a.md', first)).rejects.toThrow('the tab was closed')

    const [item] = await listTrash(base)
    expect(item).toMatchObject({ originalPath: 'notes/a.md', kind: 'file' })
    expect(await restoreFromTrash(base, item?.id ?? '')).toBe('notes/a.md')
    expect(outsideTrash(await files(base))).toEqual({ 'notes/a.md': 'a' })
  })

  it('a restore cut before the item is cleaned up still restored the file, and the leftover is hidden', async () => {
    const base = await vault({ 'a.md': 'a' })
    const item = await moveToTrash(base, 'a.md', first)
    const fs = withHooks(base, {
      beforeRemove: () => {
        throw new VaultFsError('io', TRASH_DIR)
      },
    })

    expect(await restoreFromTrash(fs, item.id)).toBe('a.md')
    expect(await listTrash(base)).toEqual([])
    expect(outsideTrash(await files(base))).toEqual({ 'a.md': 'a' })
    await emptyTrash(base)
    expect(await files(base)).toEqual({ 'a.md': 'a' })
  })
})

/**
 * A handle whose folder moves are not atomic, as Chromium's OPFS moves a folder: each file is
 * copied to the new place, then the old folder is removed file by file. `fail` cuts it after
 * `after` files of that phase.
 */
function copyingMoves(fs: VaultFS, fail: { phase: 'copy' | 'remove'; after: number }): VaultFS {
  return {
    list: (dir, opts) => fs.list(dir, opts),
    stat: (path) => fs.stat(path),
    readText: (path) => fs.readText(path),
    readBytes: (path) => fs.readBytes(path),
    write: (path, data, opts) => fs.write(path, data, opts),
    remove: (path) => fs.remove(path),
    watch: (onChange) => fs.watch(onChange),
    rename: async (from, to) => {
      const parent = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : ''
      const own = (await fs.list(parent)).find((entry) => entry.path === from)
      if (own?.kind !== 'dir') return fs.rename(from, to)
      const entries = await fs.list(from, { recursive: true })
      const filesOf = entries.filter((entry) => entry.kind === 'file')
      let copied = 0
      for (const entry of filesOf) {
        if (fail.phase === 'copy' && copied === fail.after) throw new VaultFsError('io', to)
        const { bytes } = await fs.readBytes(entry.path)
        await fs.write(`${to}${entry.path.slice(from.length)}`, bytes)
        copied++
      }
      let removed = 0
      for (const entry of filesOf) {
        if (fail.phase === 'remove' && removed === fail.after) throw new VaultFsError('io', from)
        await fs.remove(entry.path)
        removed++
      }
      await fs.remove(from)
    },
  }
}

describe('a folder moves whole or stays whole', () => {
  const course = {
    'courses/grafos/course.md': 'curso',
    'courses/grafos/01.md': 'aula 1',
    'courses/grafos/02.md': 'aula 2',
    'courses/grafos/assets/a.png': 'png a',
    'courses/grafos/assets/b.png': 'png b',
    'outra.md': 'fica',
  }

  it('a move cut while copying leaves the folder where it was, whole, and nothing in the trash', async () => {
    const base = await vault(course)
    const fs = copyingMoves(base, { phase: 'copy', after: 2 })

    await expect(moveToTrash(fs, 'courses/grafos', first)).rejects.toThrow()

    expect(await files(base)).toEqual(course)
    expect(await listTrash(base)).toEqual([])
  })

  it('a move cut while removing the old folder finishes it: the whole folder is in the trash', async () => {
    const base = await vault(course)
    const fs = copyingMoves(base, { phase: 'remove', after: 2 })

    const item = await moveToTrash(fs, 'courses/grafos', first)

    expect(item).toMatchObject({ originalPath: 'courses/grafos', kind: 'dir' })
    expect(outsideTrash(await files(base))).toEqual({ 'outra.md': 'fica' })
    expect(await listTrash(base)).toEqual([item])
    expect(await restoreFromTrash(base, item.id)).toBe('courses/grafos')
    expect(await files(base)).toEqual(course)
  })

  it('moves a folder of many files and images in one item', async () => {
    const many: Record<VaultPath, string> = { 'courses/big/course.md': 'curso' }
    for (let n = 0; n < 300; n++)
      many[`courses/big/${String(n).padStart(3, '0')}.md`] = `aula ${String(n)}`
    for (let n = 0; n < 120; n++)
      many[`courses/big/assets/img-${String(n)}.png`] = `png ${String(n)}`
    const base = await vault(many)

    const item = await moveToTrash(
      copyingMoves(base, { phase: 'copy', after: 10_000 }),
      'courses/big',
      first,
    )

    expect(outsideTrash(await files(base))).toEqual({})
    expect(await restoreFromTrash(base, item.id)).toBe('courses/big')
    expect(await files(base)).toEqual(many)
  })
})

describe('a course in the trash beside versions kept by the MCP server', () => {
  it('lists both, and each restores on its own without replacing anything', async () => {
    const fs = await vault({
      'courses/grafos/course.md': 'curso',
      'courses/grafos/01.md': 'aula nova',
    })
    const version = await keepPreviousVersion(fs, 'courses/grafos/01.md', 'aula antiga', first)
    const course = await moveToTrash(fs, 'courses/grafos', second)

    expect(await listTrash(fs)).toEqual([course, { ...version, replaced: true }])
    expect(await restoreFromTrash(fs, course.id)).toBe('courses/grafos')
    expect(await restoreFromTrash(fs, version.id)).toBe('courses/grafos/01 2.md')
    expect(outsideTrash(await files(fs))).toEqual({
      'courses/grafos/course.md': 'curso',
      'courses/grafos/01.md': 'aula nova',
      'courses/grafos/01 2.md': 'aula antiga',
    })
  })
})
