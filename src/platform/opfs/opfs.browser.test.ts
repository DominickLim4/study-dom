// Type-only: brings in the Playwright typing of cdp().send.
import type {} from '@vitest/browser-playwright'
import { ulid } from 'ulid'
import { afterEach, describe, expect, it } from 'vitest'
import { cdp, server } from 'vitest/browser'
import { platformContract } from '@/platform/testing/platform-contract'
import { expectVaultFsError, vaultFsContract } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type Platform, type VaultFS, type VaultPath } from '@/platform/types'
import { explainWriteFailure, toVaultFsError } from './errors'
import { createOpfsPlatform } from './opfs'

const namespaces: string[] = []

function freshNamespace(): string {
  const namespace = `test-${ulid()}`
  namespaces.push(namespace)
  return namespace
}

afterEach(async () => {
  const opfs = await navigator.storage.getDirectory()
  for (const namespace of namespaces.splice(0)) {
    await opfs.removeEntry(namespace, { recursive: true }).catch(() => undefined)
    // Completes once the page lets go of its connection; nothing to wait for here.
    indexedDB.deleteDatabase(`${namespace}-local`)
  }
})

async function restore(platform: Platform): Promise<VaultFS> {
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the browser platform always has a vault')
  return fs
}

/** Two platforms on one namespace behave like two tabs of the app. */
function twoTabs(): [Platform, Platform] {
  const namespace = freshNamespace()
  return [createOpfsPlatform({ namespace }), createOpfsPlatform({ namespace })]
}

async function namespaceDir(namespace: string): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(namespace)
}

async function vaultFolders(namespace: string): Promise<string[]> {
  const vaults = await (await namespaceDir(namespace)).getDirectoryHandle('vaults')
  const names: string[] = []
  for await (const name of vaults.keys()) names.push(name)
  return names.sort()
}

vaultFsContract('opfs', () => restore(createOpfsPlatform({ namespace: freshNamespace() })))

platformContract('opfs', () => Promise.resolve(createOpfsPlatform({ namespace: freshNamespace() })))

describe('OPFS adapter', { timeout: 30_000 }, () => {
  it('keeps the vault across a reload', async () => {
    const namespace = freshNamespace()
    const before = await restore(createOpfsPlatform({ namespace }))
    await before.write('notes/a.md', 'persisted')

    const after = await restore(createOpfsPlatform({ namespace }))

    expect((await after.readText('notes/a.md')).text).toBe('persisted')
  })

  it('never lets a tab overwrite a change it has not seen (F2)', async () => {
    const [tabA, tabB] = twoTabs()
    const a = await restore(tabA)
    const b = await restore(tabB)
    await a.write('nota.md', 'version 1')
    const seenByA: VaultPath[][] = []
    a.watch((paths) => {
      seenByA.push(paths)
    })

    const read = await a.readText('nota.md')
    await b.write('nota.md', 'version 2')

    await expectVaultFsError(
      a.write('nota.md', 'stale edit', { ifUnchanged: read.stat }),
      'changed',
    )
    expect((await b.readText('nota.md')).text).toBe('version 2')
    await expect.poll(() => seenByA).toContainEqual(['nota.md'])
  })

  it('lets exactly one of two tabs win a race of conditional writes', async () => {
    const [tabA, tabB] = twoTabs()
    const a = await restore(tabA)
    const b = await restore(tabB)
    const base = await a.write('nota.md', 'base')

    const results = await Promise.allSettled([
      a.write('nota.md', 'from tab A', { ifUnchanged: base }),
      b.write('nota.md', 'from tab B', { ifUnchanged: base }),
    ])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const [loser] = results.filter((result) => result.status === 'rejected')
    expect((loser?.reason as VaultFsError).code).toBe('changed')
  })

  it('never returns bytes from one version with the stat of another', async () => {
    const [tabA, tabB] = twoTabs()
    const reader = await restore(tabA)
    const writer = await restore(tabB)
    const versions = ['a', 'bb'.repeat(500), 'ccc'.repeat(3000), 'dddd'.repeat(20)]
    await writer.write('busy.md', versions[0] ?? '')

    // Each write to one file waits for the clock to pass its last mtime (a second on WebKit).
    const progress = { done: false }
    const writes = (async () => {
      for (let round = 1; round <= 8; round++) {
        await writer.write('busy.md', versions[round % versions.length] ?? '')
      }
      progress.done = true
    })()
    let reads = 0
    while (!progress.done || reads < 20) {
      reads += 1
      const result = await reader.readText('busy.md').catch((error: unknown) => {
        // Under constant writes a read may give up; it must say so, never return mixed bytes.
        expect(error).toBeInstanceOf(VaultFsError)
        return null
      })
      if (result === null) continue
      expect(versions).toContain(result.text)
      expect(new TextEncoder().encode(result.text).length).toBe(result.stat.size)
    }
    await writes
  }, 60_000)

  it('tells another tab when its vault was replaced, and refuses its writes', async () => {
    const [tabA, tabB] = twoTabs()
    const a = await restore(tabA)
    await a.write('old.md', 'old')
    const b = await restore(tabB)
    const seenByB: VaultPath[][] = []
    b.watch((paths) => {
      seenByB.push(paths)
    })

    const staged = await tabA.stageVault()
    await staged.fs.write('new.md', 'new')
    await staged.commit()

    await expect.poll(() => seenByB).toContainEqual([''])
    await expectVaultFsError(b.write('old.md', 'late edit from tab B'), 'unavailable')
    expect((await (await restore(tabB)).list('')).map((entry) => entry.path)).toEqual(['new.md'])
  })

  it('collects folders left by an interrupted import, but not one still running', async () => {
    const [tabA, tabB] = twoTabs()
    await restore(tabA)
    const running = await tabA.stageVault()
    await running.fs.write('in-progress.md', 'x')
    const orphanId = ulid()
    const vaults = await (await namespaceDir(namespaces.at(-1) ?? '')).getDirectoryHandle('vaults')
    const orphan = await vaults.getDirectoryHandle(orphanId, { create: true })
    await orphan.getFileHandle('leftover.md', { create: true })

    await restore(tabB)

    const folders = await vaultFolders(namespaces.at(-1) ?? '')
    expect(folders).not.toContain(orphanId)
    expect(folders).toHaveLength(2)
    await running.commit()
    expect((await (await restore(tabB)).list('')).map((entry) => entry.path)).toEqual([
      'in-progress.md',
    ])
  })

  it('does not bring back a vault folder that disappeared', async () => {
    const namespace = freshNamespace()
    const fs = await restore(createOpfsPlatform({ namespace }))
    await fs.write('a.md', 'a')
    const [folder] = await vaultFolders(namespace)
    const vaults = await (await namespaceDir(namespace)).getDirectoryHandle('vaults')
    await vaults.removeEntry(folder ?? '', { recursive: true })

    await expect(fs.write('b.md', 'b')).rejects.toBeInstanceOf(VaultFsError)
    await expectVaultFsError(fs.readText('a.md'), 'unavailable')
    expect(await vaultFolders(namespace)).toEqual([])
  })

  it('refuses to guess when the active vault pointer is unreadable', async () => {
    const namespace = freshNamespace()
    await (await restore(createOpfsPlatform({ namespace }))).write('a.md', 'a')
    const pointer = await (await namespaceDir(namespace)).getFileHandle('current')
    const writable = await pointer.createWritable()
    await writable.write('garbage')
    await writable.close()
    const foldersBefore = await vaultFolders(namespace)

    await expectVaultFsError(createOpfsPlatform({ namespace }).restoreVault(), 'io')
    expect(await vaultFolders(namespace)).toEqual(foldersBefore)
  })

  it('hides the files a browser keeps while a write is in progress', async () => {
    const namespace = freshNamespace()
    const fs = await restore(createOpfsPlatform({ namespace }))
    await fs.write('a.md', 'a')
    const [folder] = await vaultFolders(namespace)
    const vaults = await (await namespaceDir(namespace)).getDirectoryHandle('vaults')
    const file = await (await vaults.getDirectoryHandle(folder ?? '')).getFileHandle('a.md')
    const writable = await file.createWritable()
    await writable.write('in progress')

    const listed = (await fs.list('', { recursive: true })).map((entry) => entry.path)

    await writable.close()
    expect(listed).toEqual(['a.md'])
  })

  it('keeps device state across reloads', async () => {
    const namespace = freshNamespace()
    await createOpfsPlatform({ namespace }).local.set('theme', 'dark')

    expect(await createOpfsPlatform({ namespace }).local.get('theme')).toBe('dark')
  })
})

describe('OPFS adapter when storage is missing or refused (F4)', () => {
  it('reports a browser without the private file system as unavailable', async () => {
    const platform = createOpfsPlatform({ namespace: freshNamespace(), storage: undefined })

    await expectVaultFsError(platform.restoreVault(), 'unavailable')
    await expectVaultFsError(platform.stageVault(), 'unavailable')
    expect(await platform.storage.persisted()).toBe(false)
    expect(await platform.storage.requestPersist()).toBe(false)
    expect(await platform.storage.estimate()).toBeNull()
  })

  it.each(['SecurityError', 'UnknownError', 'NotAllowedError', 'InvalidStateError'])(
    'reports a refused private file system (%s) as unavailable',
    async (name) => {
      const refused = Promise.reject(new DOMException('refused', name))
      refused.catch(() => undefined)
      const platform = createOpfsPlatform({
        namespace: freshNamespace(),
        storage: {
          getDirectory: () => refused,
          persisted: () => Promise.reject(new DOMException('refused', name)),
          persist: () => Promise.reject(new DOMException('refused', name)),
          estimate: () => Promise.reject(new DOMException('refused', name)),
        },
      })

      await expectVaultFsError(platform.restoreVault(), 'unavailable')
      expect(await platform.storage.persisted()).toBe(false)
      expect(await platform.storage.estimate()).toBeNull()
    },
  )

  it.each([
    ['NotFoundError', 'read', 'not-found'],
    ['TypeMismatchError', 'read', 'not-found'],
    ['TypeMismatchError', 'write', 'exists'],
    ['QuotaExceededError', 'write', 'quota'],
    ['SecurityError', 'read', 'unavailable'],
    ['NotAllowedError', 'write', 'unavailable'],
    ['InvalidModificationError', 'write', 'io'],
    ['UnknownError', 'read', 'io'],
  ] as const)('maps %s while trying to %s to %s', (name, intent, code) => {
    const mapped = toVaultFsError(new DOMException('browser error', name), 'a.md', intent)

    expect(mapped.code).toBe(code)
    expect(mapped.path).toBe('a.md')
  })
})

describe('explaining a failed write', () => {
  const aborted = new DOMException('Failed to write data to data pipe', 'AbortError')

  it('calls an aborted write that could not fit in the remaining quota a full quota', () => {
    expect(explainWriteFailure(aborted, 'a.bin', 4096, { usage: 1000, quota: 2000 }).code).toBe(
      'quota',
    )
  })

  it('keeps io when the write would have fit, or nothing is known about the quota', () => {
    expect(explainWriteFailure(aborted, 'a.bin', 10, { usage: 1000, quota: 2000 }).code).toBe('io')
    expect(explainWriteFailure(aborted, 'a.bin', 4096, undefined).code).toBe('io')
    expect(explainWriteFailure(aborted, 'a.bin', 4096, { quota: 2000 }).code).toBe('io')
  })

  it('never turns another kind of failure into quota', () => {
    const missing = new DOMException('gone', 'NotFoundError')
    expect(explainWriteFailure(missing, 'a.bin', 4096, { usage: 1999, quota: 2000 }).code).toBe(
      'not-found',
    )
  })
})

describe.runIf(server.browser === 'chromium')('OPFS adapter when the quota runs out (F4)', () => {
  async function limitQuota(bytesFree: number) {
    const { usage = 0 } = await navigator.storage.estimate()
    await cdp().send('Storage.overrideQuotaForOrigin', {
      origin: location.origin,
      quotaSize: usage + bytesFree,
    })
  }

  afterEach(async () => {
    await cdp().send('Storage.overrideQuotaForOrigin', { origin: location.origin })
  })

  it('fails with quota and keeps the previous content of the file', async () => {
    const fs = await restore(createOpfsPlatform({ namespace: freshNamespace() }))
    await fs.write('nota.md', 'conteúdo anterior')
    await limitQuota(256 * 1024)

    await expectVaultFsError(fs.write('nota.md', new Uint8Array(4 * 1024 * 1024)), 'quota')
    await expectVaultFsError(fs.write('nova.md', new Uint8Array(4 * 1024 * 1024)), 'quota')

    expect((await fs.readText('nota.md')).text).toBe('conteúdo anterior')
    expect(await fs.stat('nova.md')).toBeNull()
  })

  it('keeps the active vault when an import runs out of space', async () => {
    const platform = createOpfsPlatform({ namespace: freshNamespace() })
    const active = await restore(platform)
    await active.write('minha-nota.md', 'não pode sumir')
    const staged = await platform.stageVault()
    await limitQuota(256 * 1024)

    await expectVaultFsError(staged.fs.write('anexo.bin', new Uint8Array(4 * 1024 * 1024)), 'quota')
    await staged.discard()

    expect((await (await restore(platform)).readText('minha-nota.md')).text).toBe('não pode sumir')
  })
})
