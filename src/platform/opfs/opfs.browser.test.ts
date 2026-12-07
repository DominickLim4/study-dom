// Type-only: brings in the Playwright typing of cdp().send.
import type {} from '@vitest/browser-playwright'
import { ulid } from 'ulid'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cdp, server } from 'vitest/browser'
import { platformContract } from '@/platform/testing/platform-contract'
import {
  observe,
  tornReads,
  versionContent,
  written,
  type ReadObservation,
  type WrittenVersion,
} from '@/platform/testing/read-observations'
import { expectVaultFsError, vaultFsContract } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type Platform, type VaultFS, type VaultPath } from '@/platform/types'
import { explainWriteFailure, toVaultFsError } from './errors'
import { createOpfsPlatform, LIST_STAT_CONCURRENCY } from './opfs'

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

  it('writes at once when the clock is behind the file, as after the clock was set back', async () => {
    const fs = await restore(createOpfsPlatform({ namespace: freshNamespace() }))
    const first = await fs.write('late.md', 'one')
    const now = vi.spyOn(Date, 'now').mockReturnValue(first.mtime - 3 * 60 * 60 * 1000)
    try {
      const started = performance.now()
      const second = await fs.write('late.md', 'two', { ifUnchanged: first })
      expect(performance.now() - started).toBeLessThan(5_000)
      expect(second).not.toEqual(first)
      expect((await fs.readText('late.md')).text).toBe('two')
    } finally {
      now.mockRestore()
    }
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

  it('makes a read that starts while a write holds the file return the new version', async () => {
    const [tabA, tabB] = twoTabs()
    const namespace = namespaces.at(-1) ?? ''
    const writer = await restore(tabA)
    const reader = await restore(tabB)
    await writer.write('notes/nota.md', 'old')
    const next = versionContent(1, 16 * 1024 * 1024)

    const progress = { settled: false }
    const writing = writer.write('notes/nota.md', next).finally(() => {
      progress.settled = true
    })
    let held = false
    while (!held && !progress.settled) held = await writeInProgress(namespace)
    const read = await reader.readText('notes/nota.md')
    const stat = await writing

    expect(held, 'the read started while the write held the file').toBe(true)
    expect(read.text.length).toBe(next.length)
    expect(read.text === next).toBe(true)
    expect(read.stat).toEqual(stat)
  })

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

/**
 * Counts the `getFile` calls in flight on every file handle of the page, each held a moment so
 * that calls made together overlap; `fail` makes the calls for some names throw instead.
 */
function watchGetFile(fail: (name: string) => DOMException | undefined = () => undefined) {
  const original = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, 'getFile')
    ?.value as (this: FileSystemFileHandle) => Promise<File>
  const seen = { inFlight: 0, max: 0, calls: 0 }
  const spy = vi
    .spyOn(FileSystemFileHandle.prototype, 'getFile')
    .mockImplementation(async function (this: FileSystemFileHandle) {
      seen.calls++
      seen.inFlight++
      seen.max = Math.max(seen.max, seen.inFlight)
      try {
        await new Promise((resolve) => setTimeout(resolve, 2))
        const error = fail(this.name)
        if (error !== undefined) throw error
        return await original.call(this)
      } finally {
        seen.inFlight--
      }
    })
  return {
    seen,
    restore: () => {
      spy.mockRestore()
    },
  }
}

describe('OPFS adapter: listing', { timeout: 60_000 }, () => {
  const files = (folder: string, count: number) =>
    Array.from({ length: count }, (_, at) => `${folder}/${String(at).padStart(3, '0')}.md`)

  async function vaultWith(paths: VaultPath[]): Promise<VaultFS> {
    const fs = await restore(createOpfsPlatform({ namespace: freshNamespace() }))
    for (const path of paths) await fs.write(path, path)
    return fs
  }

  it('reads the stats of a folder several at once, never more than its limit', async () => {
    const paths = files('a', LIST_STAT_CONCURRENCY * 3)
    const fs = await vaultWith(paths)
    const getFile = watchGetFile()
    try {
      const listed = await fs.list('a')
      expect(listed.map((entry) => entry.path)).toEqual(paths)
      expect(listed.every((entry, at) => entry.size === paths[at]?.length)).toBe(true)
    } finally {
      getFile.restore()
    }
    expect(getFile.seen.calls).toBe(paths.length)
    expect(getFile.seen.max).toBeGreaterThan(1)
    expect(getFile.seen.max).toBeLessThanOrEqual(LIST_STAT_CONCURRENCY)
  })

  it('keeps to the limit across listings that run at once, as the index lists folders', async () => {
    const paths = [...files('a', LIST_STAT_CONCURRENCY * 2), ...files('b/c', LIST_STAT_CONCURRENCY)]
    const fs = await vaultWith(paths)
    const getFile = watchGetFile()
    try {
      const [a, c, all] = await Promise.all([
        fs.list('a'),
        fs.list('b/c'),
        fs.list('', { recursive: true }),
      ])
      expect(a).toHaveLength(LIST_STAT_CONCURRENCY * 2)
      expect(c).toHaveLength(LIST_STAT_CONCURRENCY)
      expect(all.filter((entry) => entry.kind === 'file').map((entry) => entry.path)).toEqual(paths)
      expect(all.filter((entry) => entry.kind === 'dir').map((entry) => entry.path)).toEqual([
        'a',
        'b',
        'b/c',
      ])
    } finally {
      getFile.restore()
    }
    expect(getFile.seen.max).toBeGreaterThan(1)
    expect(getFile.seen.max).toBeLessThanOrEqual(LIST_STAT_CONCURRENCY)
  })

  it('leaves out a file removed before its stat was read', async () => {
    const paths = files('a', 20)
    const fs = await vaultWith(paths)
    const getFile = watchGetFile((name) =>
      name === '007.md' ? new DOMException('gone', 'NotFoundError') : undefined,
    )
    try {
      const listed = await fs.list('a')
      expect(listed.map((entry) => entry.path)).toEqual(paths.filter((path) => path !== 'a/007.md'))
    } finally {
      getFile.restore()
    }
  })

  it('fails with the path of a stat that could not be read, and nothing left unhandled', async () => {
    const paths = files('a', 40)
    const fs = await vaultWith(paths)
    const getFile = watchGetFile((name) =>
      name === '003.md' || name === '030.md'
        ? new DOMException('broken', 'NotReadableError')
        : undefined,
    )
    try {
      const failure = await fs.list('a').then(
        () => null,
        (error: unknown) => error,
      )
      expect(failure).toBeInstanceOf(VaultFsError)
      expect((failure as VaultFsError).code).toBe('io')
      expect(['a/003.md', 'a/030.md']).toContain((failure as VaultFsError).path)
      // The other stats end before this test does: a second failure must not go unhandled.
      await expect.poll(() => getFile.seen.inFlight).toBe(0)
    } finally {
      getFile.restore()
    }
  })
})

/** True while some write of this namespace holds a file: writes hold its path lock exclusively. */
async function writeInProgress(namespace: string): Promise<boolean> {
  const { held = [] } = await navigator.locks.query()
  return held.some((lock) => lock.mode === 'exclusive' && lock.name?.startsWith(`${namespace}:`))
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function nextMessage(worker: Worker, kind: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { kind: string } & Record<string, unknown>
      if (data.kind !== kind) return
      worker.removeEventListener('message', onMessage)
      resolve(data)
    }
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', (event) => {
      reject(new Error(`worker error: ${event.message}`))
    })
  })
}

/** A dedicated worker with its own adapter, reading `paths` over and over until stopped. */
async function startWorkerReader(namespace: string, paths: VaultPath[]) {
  const worker = new Worker(new URL('../testing/opfs-read-loop.ts', import.meta.url), {
    type: 'module',
  })
  const started = nextMessage(worker, 'started')
  worker.postMessage({ kind: 'start', namespace, paths })
  await started
  return {
    async stop(): Promise<{ observations: ReadObservation[]; errors: string[] }> {
      const done = nextMessage(worker, 'done')
      worker.postMessage({ kind: 'stop' })
      const result = (await done) as { observations: ReadObservation[]; errors: string[] }
      worker.terminate()
      return result
    },
  }
}

/** Reads `paths` in turn, starting at `offset`, until `done()`. */
async function readLoop(
  fs: VaultFS,
  paths: VaultPath[],
  offset: number,
  done: () => boolean,
  into: { observations: ReadObservation[]; errors: string[] },
): Promise<void> {
  for (let index = offset; !done(); index++) {
    const path = paths[index % paths.length] ?? ''
    try {
      const { text, stat } = await fs.readText(path)
      into.observations.push(observe(path, text, stat))
    } catch (error) {
      into.errors.push(`${path}: ${describeError(error)}`)
    }
  }
}

describe('OPFS adapter: reads never overlap a write of the same file', { timeout: 120_000 }, () => {
  it('gives many readers in tabs and a worker only whole versions while two tabs rewrite files', async () => {
    const namespace = freshNamespace()
    const [writerA, writerB, readerTab] = await Promise.all(
      [0, 1, 2].map(() => restore(createOpfsPlatform({ namespace }))),
    )
    if (writerA === undefined || writerB === undefined || readerTab === undefined) {
      throw new Error('three tabs')
    }
    const paths = ['busy.md', 'notes/two.md', 'notes/deep/three.md']
    // Sizes that change, and rewrites that keep the size (2 MB twice, 700 kB twice).
    const lengths = [1, 300_000, 2_000_000, 2_000_000, 80, 700_000, 700_000, 5_000]
    const versions = new Map<VaultPath, WrittenVersion[]>()
    for (const path of paths) {
      const content = versionContent(0, 1_000)
      versions.set(path, [written(path, content, await writerA.write(path, content))])
    }
    const worker = await startWorkerReader(namespace, paths)
    const seen = { observations: [] as ReadObservation[], errors: [] as string[] }
    let writing = true
    const readers = [readerTab, readerTab, readerTab, writerA].map((fs, offset) =>
      readLoop(fs, paths, offset, () => !writing, seen),
    )

    const started = performance.now()
    await Promise.all(
      paths.map(async (path) => {
        for (
          let round = 1;
          round <= lengths.length || performance.now() - started < 4_000;
          round++
        ) {
          const content = versionContent(round, lengths[round % lengths.length] ?? 1)
          const stat = await (round % 2 === 0 ? writerA : writerB).write(path, content)
          versions.get(path)?.push(written(path, content, stat))
        }
      }),
    )
    writing = false
    await Promise.all(readers)
    const fromWorker = await worker.stop()

    expect([...seen.errors, ...fromWorker.errors]).toEqual([])
    expect(seen.observations.length).toBeGreaterThan(0)
    expect(fromWorker.observations.length).toBeGreaterThan(0)
    expect(tornReads([...seen.observations, ...fromWorker.observations], versions)).toEqual([])
  })

  it('lets writes through while other tabs and a worker read the same file without pause', async () => {
    const namespace = freshNamespace()
    const writer = await restore(createOpfsPlatform({ namespace }))
    const reader = await restore(createOpfsPlatform({ namespace }))
    const path = 'notes/hot.md'
    const first = versionContent(0, 200_000)
    const versions = new Map([[path, [written(path, first, await writer.write(path, first))]]])
    const worker = await startWorkerReader(namespace, [path])
    const seen = { observations: [] as ReadObservation[], errors: [] as string[] }
    let reading = true
    const readers = [0, 1, 2, 3].map((offset) =>
      readLoop(reader, [path], offset, () => !reading, seen),
    )

    const durations: number[] = []
    let readsBefore = seen.observations.length
    let readsDuringWrites = 0
    for (let round = 1; round <= 3; round++) {
      const content = versionContent(round, 200_000 + round)
      const startedAt = performance.now()
      const stat = await writer.write(path, content)
      durations.push(performance.now() - startedAt)
      versions.get(path)?.push(written(path, content, stat))
      readsDuringWrites += seen.observations.length - readsBefore
      readsBefore = seen.observations.length
    }
    reading = false
    await Promise.all(readers)
    const fromWorker = await worker.stop()

    // A write waits for the reads already running, not for every read that comes after it. On
    // WebKit a write also waits up to a second for a later mtime.
    expect(Math.max(...durations)).toBeLessThan(5_000)
    expect(readsDuringWrites).toBeGreaterThan(0)
    expect(fromWorker.observations.length).toBeGreaterThan(0)
    expect([...seen.errors, ...fromWorker.errors]).toEqual([])
    expect(tornReads([...seen.observations, ...fromWorker.observations], versions)).toEqual([])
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
