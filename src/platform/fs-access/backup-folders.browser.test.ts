import { ulid } from 'ulid'
import { afterEach, describe, expect, it } from 'vitest'
import { backupFolderContract, type FolderListing } from '@/platform/testing/backup-folder-contract'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { createFsAccessBackupFolders, wrapDirectoryHandle } from './backup-folders'

// The folder adapter over real directory handles. The system picker cannot open in a test, so the
// folders here are directories of the origin private file system, which share the same interface.

const made: string[] = []
const databases: string[] = []

afterEach(async () => {
  const root = await navigator.storage.getDirectory()
  for (const name of made.splice(0)) {
    await root.removeEntry(name, { recursive: true }).catch(() => undefined)
  }
  for (const name of databases.splice(0)) indexedDB.deleteDatabase(`${name}-backup-folders`)
})

async function freshDirectory(): Promise<FileSystemDirectoryHandle> {
  const name = `test-folder-${ulid()}`
  made.push(name)
  return (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })
}

async function seed(dir: FileSystemDirectoryHandle, entries: FolderListing): Promise<void> {
  for (const [name, content] of Object.entries(entries)) {
    if (content === 'dir') {
      const inner = await dir.getDirectoryHandle(name, { create: true })
      const writable = await (
        await inner.getFileHandle('dentro.txt', { create: true })
      ).createWritable()
      await writable.write('não mexer')
      await writable.close()
      continue
    }
    const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
    await writable.write(content)
    await writable.close()
  }
}

async function listing(dir: FileSystemDirectoryHandle): Promise<FolderListing> {
  const out: FolderListing = {}
  for await (const [name, handle] of dir.entries()) {
    out[name] = handle.kind === 'directory' ? 'dir' : await (await handle.getFile()).text()
  }
  return out
}

backupFolderContract('directory handle', async () => {
  const dir = await freshDirectory()
  return {
    folder: wrapDirectoryHandle(dir),
    seed: (entries) => seed(dir, entries),
    listing: () => listing(dir),
  }
})

const bytes = (value: string) => new TextEncoder().encode(value)

/** A method of a real handle, called on that handle (a Proxy cannot be its `this`). */
function bound(value: unknown, owner: object): unknown {
  return typeof value === 'function'
    ? (value as (...args: unknown[]) => unknown).bind(owner)
    : value
}

/** The directory, except that writing a temporary file fails the way a full disk does. */
function failingTemporaryWrites(dir: FileSystemDirectoryHandle): FileSystemDirectoryHandle {
  return new Proxy(dir, {
    get(target, key) {
      if (key === 'getFileHandle') {
        return async (name: string, options?: FileSystemGetFileOptions) => {
          const file = await target.getFileHandle(name, options)
          if (!name.endsWith('.tmp')) return file
          return new Proxy(file, {
            get(fileTarget, fileKey) {
              if (fileKey === 'createWritable') {
                return async () => {
                  const writable = await fileTarget.createWritable()
                  return {
                    write: () =>
                      Promise.reject(new DOMException('disco cheio', 'QuotaExceededError')),
                    close: () => writable.close(),
                    abort: () => writable.abort(),
                  }
                }
              }
              const value: unknown = Reflect.get(fileTarget, fileKey)
              return bound(value, fileTarget)
            },
          })
        }
      }
      const value: unknown = Reflect.get(target, key)
      return bound(value, target)
    },
  })
}

/** The directory in a browser that cannot rename a file; with `failWrites`, writing under the final name fails. */
function withoutRename(
  dir: FileSystemDirectoryHandle,
  failWrites = false,
): FileSystemDirectoryHandle {
  return new Proxy(dir, {
    get(target, key) {
      if (key !== 'getFileHandle') return bound(Reflect.get(target, key), target)
      return async (name: string, options?: FileSystemGetFileOptions) => {
        const file = await target.getFileHandle(name, options)
        return new Proxy(file, {
          get(fileTarget, fileKey) {
            if (fileKey === 'move') return undefined
            if (fileKey === 'createWritable' && failWrites && !name.endsWith('.tmp')) {
              return async () => {
                const writable = await fileTarget.createWritable()
                return {
                  write: () => Promise.reject(new DOMException('falhou', 'InvalidStateError')),
                  close: () => writable.close(),
                  abort: () => writable.abort(),
                }
              }
            }
            return bound(Reflect.get(fileTarget, fileKey), fileTarget)
          },
        })
      }
    },
  })
}

/** What a fake directory does differently from the real one under it. */
interface Faults {
  /** Renaming a file fails with this error (undefined: the browser's own rename). */
  moveFails?: string
  /** Writing under any name but a temporary one fails. */
  failFinalWrites?: boolean
  /** Looking `name` up without creating it fails with `error` (a permission taken back, say). */
  lookupFails?: { name: string; error: string }
}

function faulty(dir: FileSystemDirectoryHandle, faults: Faults): FileSystemDirectoryHandle {
  return new Proxy(dir, {
    get(target, key) {
      if (key !== 'getFileHandle') return bound(Reflect.get(target, key), target)
      return async (name: string, options?: FileSystemGetFileOptions) => {
        const lookup = faults.lookupFails
        if (lookup?.name === name && options?.create !== true) {
          throw new DOMException('recusado', lookup.error)
        }
        const file = await target.getFileHandle(name, options)
        return new Proxy(file, {
          get(fileTarget, fileKey) {
            const moveFails = faults.moveFails
            if (fileKey === 'move' && moveFails !== undefined) {
              return () => Promise.reject(new DOMException('não renomeou', moveFails))
            }
            if (fileKey === 'createWritable' && faults.failFinalWrites && !name.endsWith('.tmp')) {
              return async () => {
                const writable = await fileTarget.createWritable()
                return {
                  write: () => Promise.reject(new DOMException('falhou', 'InvalidStateError')),
                  close: () => writable.close(),
                  abort: () => writable.abort(),
                }
              }
            }
            return bound(Reflect.get(fileTarget, fileKey), fileTarget)
          },
        })
      }
    },
  })
}

const COPY = 'study-dom-c6d8e0fg-2026-12-06.zip'

/** An empty folder named like the copy: nothing may ever remove it. */
async function folderNamedLikeTheCopy(dir: FileSystemDirectoryHandle): Promise<void> {
  await dir.getDirectoryHandle(COPY, { create: true })
}

describe('directory handle folder: what a failed write leaves', () => {
  for (const [label, wrap] of [
    ['with rename', (dir: FileSystemDirectoryHandle) => dir],
    ['without rename', (dir: FileSystemDirectoryHandle) => withoutRename(dir)],
    [
      'when renaming fails',
      (dir: FileSystemDirectoryHandle) => faulty(dir, { moveFails: 'InvalidModificationError' }),
    ],
  ] as const) {
    it(`refuses to write over a folder with the copy's name and never removes it (${label})`, async () => {
      const dir = await freshDirectory()
      await folderNamedLikeTheCopy(dir)

      await expectVaultFsError(
        wrapDirectoryHandle(wrap(dir)).writeFile(COPY, bytes('cópia')),
        'invalid-path',
      )

      expect(await listing(dir)).toEqual({ [COPY]: 'dir' })
    })
  }

  for (const error of [
    'InvalidModificationError',
    'NoModificationAllowedError',
    'InvalidStateError',
  ]) {
    it(`keeps the copy of the day when renaming fails (${error}) and so does writing in place`, async () => {
      const dir = await freshDirectory()
      await seed(dir, { [COPY]: 'antes', 'notas.txt': 'minhas' })

      await expectVaultFsError(
        wrapDirectoryHandle(faulty(dir, { moveFails: error, failFinalWrites: true })).writeFile(
          COPY,
          bytes('depois'),
        ),
        'io',
      )

      expect(await listing(dir)).toEqual({ [COPY]: 'antes', 'notas.txt': 'minhas' })
    })
  }

  it('replaces the copy of the day in place when renaming over it fails', async () => {
    const dir = await freshDirectory()
    await seed(dir, { [COPY]: 'antes' })

    await wrapDirectoryHandle(faulty(dir, { moveFails: 'InvalidModificationError' })).writeFile(
      COPY,
      bytes('depois'),
    )

    expect(await listing(dir)).toEqual({ [COPY]: 'depois' })
  })

  it('removes nothing when it cannot tell whether the copy of the day is there', async () => {
    const dir = await freshDirectory()
    await seed(dir, { [COPY]: 'antes' })
    const folder = wrapDirectoryHandle(
      faulty(withoutRename(dir), {
        lookupFails: { name: COPY, error: 'NotAllowedError' },
        failFinalWrites: true,
      }),
    )

    await expectVaultFsError(folder.writeFile(COPY, bytes('depois')), 'unavailable')

    expect(await listing(dir)).toEqual({ [COPY]: 'antes' })
  })

  it('never writes into nor removes a temporary file it did not create', async () => {
    const dir = await freshDirectory()
    await seed(dir, { [`${COPY}.tmp`]: 'de outro programa' })

    await wrapDirectoryHandle(dir).writeFile(COPY, bytes('cópia'))

    expect(await listing(dir)).toEqual({ [`${COPY}.tmp`]: 'de outro programa', [COPY]: 'cópia' })
  })

  it('removes a new copy it could not fill, and nothing else, when a stray temporary file is there', async () => {
    const dir = await freshDirectory()
    await seed(dir, { [`${COPY}.tmp`]: 'de outro programa' })

    await expectVaultFsError(
      wrapDirectoryHandle(faulty(dir, { failFinalWrites: true })).writeFile(COPY, bytes('x')),
      'io',
    )

    expect(await listing(dir)).toEqual({ [`${COPY}.tmp`]: 'de outro programa' })
  })

  it('refuses a folder with the temporary name and never removes it', async () => {
    const dir = await freshDirectory()
    await dir.getDirectoryHandle(`${COPY}.tmp`, { create: true })

    await expectVaultFsError(wrapDirectoryHandle(dir).writeFile(COPY, bytes('x')), 'invalid-path')

    expect(await listing(dir)).toEqual({ [`${COPY}.tmp`]: 'dir' })
  })
})

describe('directory handle folder', () => {
  it('where the browser cannot rename, writes the copy in place and leaves no temporary file', async () => {
    const dir = await freshDirectory()
    await seed(dir, { 'study-dom-2026-12-06.zip': 'antes', 'notas.txt': 'minhas' })

    await wrapDirectoryHandle(withoutRename(dir)).writeFile(
      'study-dom-2026-12-06.zip',
      bytes('depois'),
    )

    expect(await listing(dir)).toEqual({
      'study-dom-2026-12-06.zip': 'depois',
      'notas.txt': 'minhas',
    })
  })

  it('where the browser cannot rename, a failed write keeps the earlier copy and leaves no new one', async () => {
    const dir = await freshDirectory()
    await seed(dir, { 'study-dom-2026-12-05.zip': 'ontem' })
    const folder = wrapDirectoryHandle(withoutRename(dir, true))

    await expectVaultFsError(folder.writeFile('study-dom-2026-12-05.zip', bytes('x')), 'io')
    await expectVaultFsError(folder.writeFile('study-dom-2026-12-06.zip', bytes('x')), 'io')

    expect(await listing(dir)).toEqual({ 'study-dom-2026-12-05.zip': 'ontem' })
  })

  it('a write that fails keeps the earlier copy and leaves no temporary file', async () => {
    const dir = await freshDirectory()
    await seed(dir, { 'study-dom-2026-12-06.zip': 'antes', 'notas.txt': 'minhas' })

    await expectVaultFsError(
      wrapDirectoryHandle(failingTemporaryWrites(dir)).writeFile(
        'study-dom-2026-12-06.zip',
        bytes('depois'),
      ),
      'quota',
    )

    expect(await listing(dir)).toEqual({
      'study-dom-2026-12-06.zip': 'antes',
      'notas.txt': 'minhas',
    })
  })

  it('a failed first copy of the day leaves no file under its name', async () => {
    const dir = await freshDirectory()

    await expectVaultFsError(
      wrapDirectoryHandle(failingTemporaryWrites(dir)).writeFile(
        'study-dom-2026-12-06.zip',
        bytes('x'),
      ),
      'quota',
    )

    expect(await listing(dir)).toEqual({})
  })

  it('takes its name from the folder', async () => {
    const dir = await freshDirectory()
    expect(wrapDirectoryHandle(dir).name).toBe(dir.name)
  })

  // WebKit keeps listing a removed directory of the origin's own storage as empty instead of
  // failing. That does not reach the app: the copy to a folder exists only where the browser
  // offers the folder picker (Chromium), whose real folders do fail once gone.
  const keepsRemovedDirectories =
    !navigator.userAgent.includes('Chrome') && !navigator.userAgent.includes('Firefox')
  it.skipIf(keepsRemovedDirectories)('says when the folder is gone', async () => {
    const dir = await freshDirectory()
    const folder = wrapDirectoryHandle(dir)

    await (await navigator.storage.getDirectory()).removeEntry(dir.name, { recursive: true })

    expect(await folder.access()).toBe('missing')
    await expectVaultFsError(folder.writeFile('study-dom-2026-12-06.zip', bytes('x')), 'not-found')
  })
})

describe('the chosen folders of this device', () => {
  function folders(picker?: () => Promise<FileSystemDirectoryHandle>) {
    const namespace = `test-${ulid()}`
    databases.push(namespace)
    return createFsAccessBackupFolders({ namespace, picker: picker ?? null })
  }

  it('is null where the browser cannot pick a folder', () => {
    expect(folders()).toBeNull()
  })

  it('remembers the folder of each vault across reloads (in IndexedDB) until it is forgotten', async () => {
    const dir = await freshDirectory()
    const device = folders(() => Promise.resolve(dir))
    if (device === null) throw new Error('a picker was given')
    const picked = await device.pick()
    if (picked === null) throw new Error('the picker returned a folder')

    await device.remember('v1', picked)
    const namespace = databases.at(-1) ?? ''
    const again = createFsAccessBackupFolders({ namespace, picker: () => Promise.resolve(dir) })
    const loaded = await again?.load('v1')

    expect(loaded?.name).toBe(dir.name)
    await loaded?.writeFile('study-dom-2026-12-06.zip', bytes('copia'))
    expect(await listing(dir)).toEqual({ 'study-dom-2026-12-06.zip': 'copia' })
    expect(await again?.load('v2')).toBeNull()
    await again?.forget('v1')
    expect(await again?.load('v1')).toBeNull()
  })

  it('reads a cancelled picker as no folder', async () => {
    const device = folders(() => Promise.reject(new DOMException('cancelado', 'AbortError')))
    expect(await device?.pick()).toBeNull()
  })

  it('runs one copy per vault at a time, across pages too', async () => {
    const device = folders(() => freshDirectory())
    if (device === null) throw new Error('a picker was given')
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let started = false
    const first = device.exclusive('v1', () => {
      started = true
      return held
    })
    await expect.poll(() => started).toBe(true)

    expect(await device.exclusive('v1', () => Promise.resolve())).toBe(false)
    expect(await device.exclusive('v2', () => Promise.resolve())).toBe(true)
    release()
    expect(await first).toBe(true)
    expect(await device.exclusive('v1', () => Promise.resolve())).toBe(true)
  })
})
