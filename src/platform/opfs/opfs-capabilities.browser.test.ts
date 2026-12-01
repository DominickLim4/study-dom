import { ulid } from 'ulid'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { commands, server } from 'vitest/browser'

// What the OPFS adapter relies on in each engine, asserted, plus the behaviors it works around,
// recorded in .vitest/opfs-<browser>.json so the comparison between engines can be re-run.

const observed: Record<string, unknown> = {
  browser: server.browser,
  userAgent: navigator.userAgent,
}
let dir: FileSystemDirectoryHandle

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function within<T>(ms: number, promise: Promise<T>): Promise<T | 'pending'> {
  return Promise.race([promise, sleep(ms).then(() => 'pending' as const)])
}

async function names(handle: FileSystemDirectoryHandle): Promise<string[]> {
  const found: string[] = []
  for await (const name of handle.keys()) found.push(name)
  return found.sort()
}

async function writeText(handle: FileSystemFileHandle, text: string): Promise<void> {
  const writable = await handle.createWritable()
  await writable.write(text)
  await writable.close()
}

beforeAll(async () => {
  dir = await (
    await navigator.storage.getDirectory()
  ).getDirectoryHandle(`capabilities-${ulid()}`, {
    create: true,
  })
})

afterAll(async () => {
  await (await navigator.storage.getDirectory()).removeEntry(dir.name, { recursive: true })
  await commands.writeFile(`.vitest/opfs-${server.browser}.json`, JSON.stringify(observed, null, 2))
})

describe('origin private file system capabilities', () => {
  it('replaces a file only when a writable stream closes, and keeps it on abort', async () => {
    const file = await dir.getFileHandle('atomic.txt', { create: true })
    await writeText(file, 'old')

    const writable = await file.createWritable()
    await writable.write('new content')
    const listedDuringWrite = await names(dir)
    expect(await (await file.getFile()).text()).toBe('old')
    await writable.close()
    expect(await (await file.getFile()).text()).toBe('new content')

    const aborted = await file.createWritable()
    await aborted.write('never visible')
    await aborted.abort()
    expect(await (await file.getFile()).text()).toBe('new content')
    observed['namesListedDuringWrite'] = listedDuringWrite
  })

  it('moves files with move(parent, name), silently replacing an existing target', async () => {
    const source = await dir.getFileHandle('move-source.txt', { create: true })
    await writeText(source, 'source')
    await writeText(await dir.getFileHandle('move-target.txt', { create: true }), 'target')

    await (
      source as FileSystemFileHandle & {
        move: (parent: FileSystemDirectoryHandle, name: string) => Promise<void>
      }
    ).move(dir, 'move-target.txt')

    expect(await (await (await dir.getFileHandle('move-target.txt')).getFile()).text()).toBe(
      'source',
    )
    observed['directoryMove'] =
      typeof (FileSystemDirectoryHandle.prototype as { move?: unknown }).move === 'function'
  })

  it('coordinates tabs with Web Locks and BroadcastChannel', () => {
    expect(typeof navigator.locks.request).toBe('function')
    expect(typeof BroadcastChannel).toBe('function')
  })

  it('records how names, times and stale reads behave', async () => {
    const file = await dir.getFileHandle('times.txt', { create: true })
    const mtimes: number[] = []
    for (let i = 0; i < 4; i++) {
      await writeText(file, `v${String(i)}`)
      mtimes.push((await file.getFile()).lastModified)
    }
    observed['mtimesOfQuickWrites'] = mtimes
    observed['mtimeSecondPrecision'] = mtimes.every((mtime) => mtime % 1000 === 0)

    const snapshot = await file.getFile()
    await sleep(5)
    await writeText(file, 'a longer replacement')
    observed['staleSnapshotRead'] = await snapshot.text().then(
      (text) => `returned ${JSON.stringify(text)}`,
      (error: unknown) => `threw ${error instanceof Error ? error.name : String(error)}`,
    )

    await dir.getFileHandle('Case.txt', { create: true })
    await dir.getFileHandle('case.txt', { create: true })
    observed['caseInsensitiveNames'] =
      (await names(dir)).filter((name) => name.toLowerCase() === 'case.txt').length === 1

    await dir.getFileHandle('á.txt', { create: true })
    const reported = (await names(dir)).find((name) => name.normalize('NFC') === 'á.txt')
    observed['nfcNameReportedAs'] =
      reported === 'á.txt' ? 'NFC' : reported === 'á.txt' ? 'NFD' : String(reported)
  })

  it('records the storage persistence answers and quota', async () => {
    observed['persisted'] = await navigator.storage.persisted()
    // Firefox asks the user, so the request may stay pending.
    observed['persist'] = await within(2000, navigator.storage.persist())
    const { quota, usage } = await navigator.storage.estimate()
    observed['estimate'] = { quota, usage }
    expect(typeof quota).toBe('number')
  })
})
