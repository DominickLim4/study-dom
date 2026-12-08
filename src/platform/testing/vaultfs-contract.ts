import { beforeEach, describe, expect, it } from 'vitest'
import {
  VaultFsError,
  type Stat,
  type VaultFS,
  type VaultFsErrorCode,
  type VaultPath,
} from '@/platform/types'

export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  )
}

export async function expectVaultFsError(
  promise: Promise<unknown>,
  code: VaultFsErrorCode,
): Promise<void> {
  const error = await rejectionOf(promise)
  expect(error, `expected a VaultFsError '${code}'`).toBeInstanceOf(VaultFsError)
  expect((error as VaultFsError).code).toBe(code)
}

const encoder = new TextEncoder()

async function snapshot(fs: VaultFS): Promise<{ path: VaultPath; kind: string; text?: string }[]> {
  const entries = await fs.list('', { recursive: true })
  return Promise.all(
    entries.map(async (entry) =>
      entry.kind === 'dir'
        ? { path: entry.path, kind: entry.kind }
        : { path: entry.path, kind: entry.kind, text: (await fs.readText(entry.path)).text },
    ),
  )
}

/**
 * Behavior every VaultFS adapter must share. `make` returns an empty vault, isolated from the
 * vaults of the other tests.
 */
export function vaultFsContract(name: string, make: () => Promise<VaultFS>): void {
  describe(`VaultFS contract: ${name}`, { timeout: 30_000 }, () => {
    let fs: VaultFS

    beforeEach(async () => {
      fs = await make()
    })

    describe('reading and writing', () => {
      it('writes text and reads it back with the stat that write returned', async () => {
        const text = 'Olá, grafos\n'
        const stat = await fs.write('notes/a.md', text)

        expect(stat.size).toBe(encoder.encode(text).length)
        expect(await fs.readText('notes/a.md')).toEqual({ text, stat })
        expect(await fs.stat('notes/a.md')).toEqual(stat)
      })

      it('writes bytes and reads exactly the same bytes back', async () => {
        const bytes = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) % 256)
        const stat = await fs.write('attachments/blob.bin', bytes)

        const read = await fs.readBytes('attachments/blob.bin')
        expect(Array.from(read.bytes)).toEqual(Array.from(bytes))
        expect(read.stat).toEqual(stat)
      })

      it('writes and reads back exactly a file of several megabytes, given as a view', async () => {
        // A view into a larger buffer, as a caller slicing an archive would pass.
        const buffer = Uint8Array.from({ length: 3 * 1024 * 1024 + 7 }, (_, i) => (i * 31) % 251)
        const bytes = buffer.subarray(3, buffer.length - 2)
        const stat = await fs.write('attachments/large.bin', bytes)

        const read = await fs.readBytes('attachments/large.bin')
        expect(stat.size).toBe(bytes.length)
        expect(read.bytes.length).toBe(bytes.length)
        expect(read.bytes.findIndex((byte, index) => byte !== bytes[index])).toBe(-1)
        expect(read.stat).toEqual(stat)
      })

      it('keeps a byte order mark and non-ASCII text intact', async () => {
        const text = '﻿# Árvore de decisão — ação\n'
        await fs.write('bom.md', text)

        expect((await fs.readText('bom.md')).text).toBe(text)
        const { bytes } = await fs.readBytes('bom.md')
        expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
      })

      it('refuses to decode bytes that are not UTF-8 as text', async () => {
        await fs.write('image.bin', Uint8Array.from([0xff, 0xfe, 0x00, 0xc3]))

        await expectVaultFsError(fs.readText('image.bin'), 'io')
        expect((await fs.readBytes('image.bin')).bytes.length).toBe(4)
      })

      it('does not share byte buffers with the caller', async () => {
        const bytes = Uint8Array.from([1, 2, 3])
        await fs.write('copy.bin', bytes)
        bytes[0] = 9
        const first = await fs.readBytes('copy.bin')
        first.bytes[1] = 9

        expect(Array.from((await fs.readBytes('copy.bin')).bytes)).toEqual([1, 2, 3])
      })

      it('replaces the whole content of an existing file', async () => {
        await fs.write('a.md', 'a long first version of the note')
        await fs.write('a.md', 'short')

        expect((await fs.readText('a.md')).text).toBe('short')
      })

      it('writes an empty file', async () => {
        const stat = await fs.write('empty.md', '')

        expect(stat.size).toBe(0)
        expect((await fs.readText('empty.md')).text).toBe('')
      })

      it('creates missing parent folders', async () => {
        await fs.write('a/b/c.md', 'x')

        expect(await fs.stat('a')).not.toBeNull()
        expect((await fs.list('a')).map((entry) => [entry.path, entry.kind])).toEqual([
          ['a/b', 'dir'],
        ])
      })

      it('throws not-found when reading a missing file or a folder', async () => {
        await fs.write('folder/inside.md', 'x')

        await expectVaultFsError(fs.readText('missing.md'), 'not-found')
        await expectVaultFsError(fs.readBytes('missing/deeper.md'), 'not-found')
        await expectVaultFsError(fs.readText('folder'), 'not-found')
      })

      it('throws exists when a folder is in the way of a file, or a file in the way of a folder', async () => {
        await fs.write('folder/inside.md', 'x')
        await fs.write('file.md', 'y')

        await expectVaultFsError(fs.write('folder', 'z'), 'exists')
        await expectVaultFsError(fs.write('file.md/child.md', 'z'), 'exists')
        expect(await snapshot(fs)).toEqual([
          { path: 'file.md', kind: 'file', text: 'y' },
          { path: 'folder', kind: 'dir' },
          { path: 'folder/inside.md', kind: 'file', text: 'x' },
        ])
      })
    })

    describe('stat and list', () => {
      it('returns null for the stat of a missing path', async () => {
        expect(await fs.stat('missing.md')).toBeNull()
        expect(await fs.stat('missing/deeper.md')).toBeNull()
      })

      it('returns a stat for the root and for folders', async () => {
        await fs.write('folder/a.md', 'x')

        expect(await fs.stat('')).not.toBeNull()
        expect(await fs.stat('folder')).toMatchObject({ size: 0 })
      })

      it('lists an empty vault as empty', async () => {
        expect(await fs.list('')).toEqual([])
        expect(await fs.list('', { recursive: true })).toEqual([])
      })

      it('lists one level sorted by path, with kinds and file sizes', async () => {
        await fs.write('b.md', 'bb')
        await fs.write('a.md', 'a')
        await fs.write('c/d.md', 'dddd')
        await fs.write('a-b.md', 'ab')

        const entries = await fs.list('')
        expect(entries.map(({ path, kind }) => [path, kind])).toEqual([
          ['a-b.md', 'file'],
          ['a.md', 'file'],
          ['b.md', 'file'],
          ['c', 'dir'],
        ])
        expect(entries.find((entry) => entry.path === 'b.md')?.size).toBe(2)
      })

      it('lists recursively with full paths sorted by path', async () => {
        await fs.write('notes/z.md', 'z')
        await fs.write('notes/sub/y.md', 'y')
        await fs.write('a.md', 'a')

        expect((await fs.list('', { recursive: true })).map((entry) => entry.path)).toEqual([
          'a.md',
          'notes',
          'notes/sub',
          'notes/sub/y.md',
          'notes/z.md',
        ])
        expect((await fs.list('notes')).map((entry) => entry.path)).toEqual([
          'notes/sub',
          'notes/z.md',
        ])
      })

      it('throws not-found when listing a missing folder or a file', async () => {
        await fs.write('a.md', 'a')

        await expectVaultFsError(fs.list('missing'), 'not-found')
        await expectVaultFsError(fs.list('a.md'), 'not-found')
      })
    })

    describe('conditional writes (ifUnchanged)', () => {
      it('writes when the file still has the expected stat', async () => {
        const first = await fs.write('note.md', 'one')
        const second = await fs.write('note.md', 'one, two', { ifUnchanged: first })

        expect(second).not.toEqual(first)
        expect((await fs.readText('note.md')).text).toBe('one, two')
      })

      it('throws changed and keeps the content when the file has another stat', async () => {
        const first = await fs.write('note.md', 'one')
        await fs.write('note.md', 'changed elsewhere')

        await expectVaultFsError(fs.write('note.md', 'stale', { ifUnchanged: first }), 'changed')
        expect((await fs.readText('note.md')).text).toBe('changed elsewhere')
      })

      it('throws changed when the expected file was removed', async () => {
        const first = await fs.write('note.md', 'one')
        await fs.remove('note.md')

        await expectVaultFsError(fs.write('note.md', 'stale', { ifUnchanged: first }), 'changed')
        expect(await fs.stat('note.md')).toBeNull()
      })

      it('with null, creates a missing file and refuses to replace an existing one', async () => {
        await fs.write('new.md', 'created', { ifUnchanged: null })

        await expectVaultFsError(fs.write('new.md', 'again', { ifUnchanged: null }), 'exists')
        expect((await fs.readText('new.md')).text).toBe('created')
      })

      it('gives every write a new stat, even for the same size right away', async () => {
        const first = await fs.write('note.md', 'aaaa')
        const second = await fs.write('note.md', 'bbbb')
        const third = await fs.write('note.md', 'cc')
        const fourth = await fs.write('note.md', 'dddd')

        expect(second).not.toEqual(first)
        expect(fourth).not.toEqual(first)
        expect(fourth).not.toEqual(second)
        expect(fourth).not.toEqual(third)
        await expectVaultFsError(fs.write('note.md', 'stale', { ifUnchanged: first }), 'changed')
        await expectVaultFsError(fs.write('note.md', 'stale', { ifUnchanged: second }), 'changed')
        expect((await fs.readText('note.md')).text).toBe('dddd')
      })

      it('lets exactly one of two racing conditional writes win', async () => {
        const base = await fs.write('note.md', 'base')

        const results = await Promise.allSettled([
          fs.write('note.md', 'from the first writer', { ifUnchanged: base }),
          fs.write('note.md', 'from the second writer', { ifUnchanged: base }),
        ])

        const winners = results.filter((result) => result.status === 'fulfilled')
        const losers = results.filter((result) => result.status === 'rejected')
        expect(winners).toHaveLength(1)
        expect(losers).toHaveLength(1)
        expect((losers[0]?.reason as VaultFsError).code).toBe('changed')
        const winnerText =
          results[0].status === 'fulfilled' ? 'from the first writer' : 'from the second writer'
        expect((await fs.readText('note.md')).text).toBe(winnerText)
      })
    })

    describe('rename', () => {
      it('moves a file, creating the destination folders', async () => {
        await fs.write('a.md', 'conteúdo')

        await fs.rename('a.md', 'arquivo/2026/b.md')

        expect(await fs.stat('a.md')).toBeNull()
        expect((await fs.readText('arquivo/2026/b.md')).text).toBe('conteúdo')
      })

      it('moves a folder with everything inside it', async () => {
        await fs.write('pasta/a.md', 'a')
        await fs.write('pasta/sub/b.md', 'b')

        await fs.rename('pasta', 'outra/pasta2')

        expect(await snapshot(fs)).toEqual([
          { path: 'outra', kind: 'dir' },
          { path: 'outra/pasta2', kind: 'dir' },
          { path: 'outra/pasta2/a.md', kind: 'file', text: 'a' },
          { path: 'outra/pasta2/sub', kind: 'dir' },
          { path: 'outra/pasta2/sub/b.md', kind: 'file', text: 'b' },
        ])
      })

      it('throws exists when the destination exists and leaves both untouched', async () => {
        await fs.write('a.md', 'a')
        await fs.write('b.md', 'b')
        await fs.write('folder/c.md', 'c')

        await expectVaultFsError(fs.rename('a.md', 'b.md'), 'exists')
        await expectVaultFsError(fs.rename('a.md', 'folder'), 'exists')
        await expectVaultFsError(fs.rename('folder', 'b.md'), 'exists')
        expect(await snapshot(fs)).toEqual([
          { path: 'a.md', kind: 'file', text: 'a' },
          { path: 'b.md', kind: 'file', text: 'b' },
          { path: 'folder', kind: 'dir' },
          { path: 'folder/c.md', kind: 'file', text: 'c' },
        ])
      })

      it('throws not-found for a missing source', async () => {
        await expectVaultFsError(fs.rename('missing.md', 'b.md'), 'not-found')
      })

      it('refuses to move a folder into itself', async () => {
        await fs.write('pasta/a.md', 'a')

        await expectVaultFsError(fs.rename('pasta', 'pasta/dentro'), 'invalid-path')
        expect((await fs.readText('pasta/a.md')).text).toBe('a')
      })

      it('changes only the case of a name', async () => {
        await fs.write('nota.md', 'x')

        await fs.rename('nota.md', 'Nota.md')

        expect((await fs.list('')).map((entry) => entry.path)).toEqual(['Nota.md'])
        expect((await fs.readText('Nota.md')).text).toBe('x')
      })

      it('treats a rename onto the same path as a no-op', async () => {
        await fs.write('nota.md', 'x')

        await fs.rename('nota.md', 'nota.md')

        expect((await fs.readText('nota.md')).text).toBe('x')
      })
    })

    describe('remove', () => {
      it('removes a file', async () => {
        await fs.write('a.md', 'a')
        await fs.write('b.md', 'b')

        await fs.remove('a.md')

        expect((await fs.list('')).map((entry) => entry.path)).toEqual(['b.md'])
      })

      it('removes a folder recursively', async () => {
        await fs.write('pasta/a.md', 'a')
        await fs.write('pasta/sub/b.md', 'b')
        await fs.write('fica.md', 'c')

        await fs.remove('pasta')

        expect((await fs.list('', { recursive: true })).map((entry) => entry.path)).toEqual([
          'fica.md',
        ])
      })

      it('throws not-found for a missing path', async () => {
        await expectVaultFsError(fs.remove('missing.md'), 'not-found')
      })
    })

    describe('paths', () => {
      const invalid = ['../escape.md', '/absolute.md', 'back\\slash.md', 'CON.md', 'swap.md.crswap']

      it.each(invalid)('rejects %s in every operation', async (path) => {
        await fs.write('ok.md', 'ok')

        await expectVaultFsError(fs.list(path), 'invalid-path')
        await expectVaultFsError(fs.stat(path), 'invalid-path')
        await expectVaultFsError(fs.readText(path), 'invalid-path')
        await expectVaultFsError(fs.readBytes(path), 'invalid-path')
        await expectVaultFsError(fs.write(path, 'x'), 'invalid-path')
        await expectVaultFsError(fs.rename('ok.md', path), 'invalid-path')
        await expectVaultFsError(fs.rename(path, 'other.md'), 'invalid-path')
        await expectVaultFsError(fs.remove(path), 'invalid-path')
        expect(await snapshot(fs)).toEqual([{ path: 'ok.md', kind: 'file', text: 'ok' }])
      })

      // Files the systems make in folders by themselves: the desktop app leaves them out of the
      // vault on every system, so a note given such a name would vanish once written.
      const systemNames = [
        '.DS_Store',
        'notes/.ds_store',
        '.localized',
        '._a.md',
        'notes/._pasta/a.md',
        'Thumbs.db',
        'notes/desktop.ini',
      ]

      it.each(systemNames)('refuses to create or move anything to %s', async (path) => {
        await fs.write('ok.md', 'ok')

        await expectVaultFsError(fs.write(path, 'x'), 'invalid-path')
        await expectVaultFsError(fs.rename('ok.md', path), 'invalid-path')
        expect(await snapshot(fs)).toEqual([{ path: 'ok.md', kind: 'file', text: 'ok' }])
      })

      it('refuses to write, move or remove the root', async () => {
        await fs.write('ok.md', 'ok')

        await expectVaultFsError(fs.write('', 'x'), 'invalid-path')
        await expectVaultFsError(fs.rename('', 'x'), 'invalid-path')
        await expectVaultFsError(fs.rename('ok.md', ''), 'invalid-path')
        await expectVaultFsError(fs.remove(''), 'invalid-path')
        expect(await snapshot(fs)).toEqual([{ path: 'ok.md', kind: 'file', text: 'ok' }])
      })

      it('stores names in NFC, whatever form the caller used', async () => {
        await fs.write('notas/Árvore.md', 'x')

        expect((await fs.list('notas')).map((entry) => entry.path)).toEqual(['notas/Árvore.md'])
        expect((await fs.readText('notas/Árvore.md')).text).toBe('x')
      })

      it('refuses to create a name that differs from an existing one only by case', async () => {
        await fs.write('notas/nota.md', 'original')

        await expectVaultFsError(fs.write('notas/Nota.md', 'other'), 'exists')
        await expectVaultFsError(fs.write('Notas/outra.md', 'other'), 'exists')
        await fs.write('b.md', 'b')
        await expectVaultFsError(fs.rename('b.md', 'NOTAS'), 'exists')
        expect(await snapshot(fs)).toEqual([
          { path: 'b.md', kind: 'file', text: 'b' },
          { path: 'notas', kind: 'dir' },
          { path: 'notas/nota.md', kind: 'file', text: 'original' },
        ])
      })
    })

    describe('watch', () => {
      it('reports the paths each mutation changed and stops after unsubscribing', async () => {
        const seen: VaultPath[][] = []
        const unsubscribe = fs.watch((paths) => {
          seen.push(paths)
        })

        await fs.write('a.md', 'a')
        await fs.rename('a.md', 'b.md')
        await fs.remove('b.md')
        await expect.poll(() => seen.length).toBe(3)
        expect(seen).toEqual([['a.md'], ['a.md', 'b.md'], ['b.md']])

        unsubscribe()
        await fs.write('c.md', 'c')
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(seen).toHaveLength(3)
      })

      it('does not report failed mutations', async () => {
        const seen: VaultPath[][] = []
        const unsubscribe = fs.watch((paths) => {
          seen.push(paths)
        })
        const stat: Stat = { size: 999, mtime: 1 }

        await expectVaultFsError(fs.write('a.md', 'a', { ifUnchanged: stat }), 'changed')
        await new Promise((resolve) => setTimeout(resolve, 50))
        unsubscribe()
        expect(seen).toEqual([])
      })
    })
  })
}
