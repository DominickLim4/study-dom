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

  it('records what a writable stream does with a view into a larger buffer', async () => {
    // The adapter writes copies, never views: WebKit writes the view's whole buffer.
    const file = await dir.getFileHandle('view.bin', { create: true })
    const buffer = Uint8Array.from({ length: 100 }, (_, index) => index)
    const writable = await file.createWritable()
    await writable.write(buffer.subarray(10, 20))
    await writable.close()
    const bytes = new Uint8Array(await (await file.getFile()).arrayBuffer())
    observed['writeOfAView'] =
      bytes.length === 10 && bytes[0] === 10
        ? 'writes the view'
        : `wrote ${String(bytes.length)} bytes starting with ${String(bytes[0])}`
  })

  it('records what readers and listings see while another write to the same file closes', async () => {
    // Raw engine behavior, without the adapter's locks: one writer replaces the file again and
    // again (sizes that change, and rewrites that keep the size) while others read it whole, take
    // its stat, and list its folder.
    const folder = await dir.getDirectoryHandle('torn', { create: true })
    const file = await folder.getFileHandle('torn.bin', { create: true })
    const sizes = [64 * 1024, 1024 * 1024, 4 * 1024 * 1024, 4 * 1024 * 1024, 256 * 1024]
    // 250 fills over 5 sizes: a fill always comes with the same size.
    const sizeOf = (fill: number) => sizes[(fill - 1) % sizes.length] ?? 0
    const statKey = (snapshot: File) => `${String(snapshot.size)}@${String(snapshot.lastModified)}`
    const finals = new Set<string>()
    const counts: Record<string, Record<string, number>> = { read: {}, stat: {}, listing: {} }
    const count = (what: string, kind: string) => {
      const bucket = (counts[what] ??= {})
      bucket[kind] = (bucket[kind] ?? 0) + 1
    }
    const errorName = (error: unknown) => (error instanceof Error ? error.name : String(error))
    const torn: { kind: string; stat: string; after: string; undetectable: boolean }[] = []
    const statsSeen = new Set<string>()
    const replace = async (round: number) => {
      const fill = 1 + (round % 250)
      const writable = await file.createWritable()
      await writable.write(new Uint8Array(sizeOf(fill)).fill(fill))
      await writable.close()
      finals.add(statKey(await file.getFile()))
    }
    await replace(0)
    let writing = true
    let writes = 1

    const writer = (async () => {
      const started = performance.now()
      for (let round = 1; performance.now() - started < 4000; round++) {
        await replace(round)
        writes += 1
      }
      writing = false
    })()

    const reader = async () => {
      while (writing) {
        let snapshot: File
        try {
          snapshot = await file.getFile()
        } catch (error) {
          count('read', `getFile threw ${errorName(error)}`)
          continue
        }
        let bytes: Uint8Array
        try {
          bytes = new Uint8Array(await snapshot.arrayBuffer())
        } catch (error) {
          count('read', `reading threw ${errorName(error)}`)
          continue
        }
        const after = await file.getFile().catch(() => null)
        // Sampled every 512 bytes: a torn read can pass for whole here, never the other way.
        const values = new Set<number>()
        for (let index = 0; index < bytes.length; index += 512) values.add(bytes[index] ?? 0)
        const [only] = values
        if (
          values.size === 1 &&
          only !== undefined &&
          only !== 0 &&
          sizeOf(only) === bytes.length
        ) {
          count('read', 'whole version')
          continue
        }
        const kind =
          bytes.length === 0
            ? 'empty'
            : values.size === 1 && only === 0
              ? 'zero-filled'
              : values.has(0)
                ? 'partly zero'
                : values.size > 1
                  ? 'two versions mixed'
                  : 'one version cut short'
        const undetectable =
          after !== null && bytes.length === snapshot.size && statKey(after) === statKey(snapshot)
        count('read', undetectable ? `${kind}, same size and stat before and after` : kind)
        if (torn.length < 12) {
          torn.push({
            kind,
            stat: statKey(snapshot),
            after: String(after && statKey(after)),
            undetectable,
          })
        }
        if (undetectable) statsSeen.add(`torn ${statKey(snapshot)}`)
      }
    }

    const statPoller = async () => {
      while (writing) {
        try {
          const snapshot = await (await folder.getFileHandle('torn.bin')).getFile()
          statsSeen.add(statKey(snapshot))
          count('stat', 'ok')
        } catch (error) {
          count('stat', `threw ${errorName(error)}`)
        }
      }
    }

    const listingPoller = async () => {
      while (writing) {
        let found: FileSystemHandle | undefined
        for await (const [name, child] of folder.entries()) {
          if (name === 'torn.bin') found = child
          else count('listing', `also listed ${name}`)
        }
        if (!(found instanceof FileSystemFileHandle)) {
          count('listing', 'file missing from the listing')
          continue
        }
        try {
          statsSeen.add(statKey(await found.getFile()))
          count('listing', 'ok')
        } catch (error) {
          count('listing', `getFile of the listed file threw ${errorName(error)}`)
        }
      }
    }

    await Promise.all([writer, reader(), reader(), reader(), statPoller(), listingPoller()])
    const tornStats = [...statsSeen].filter((key) => key.startsWith('torn '))
    observed['duringClose'] = {
      writes,
      ...counts,
      torn,
      tornWithTheStatOfAWholeVersion: tornStats.filter((key) => finals.has(key.slice(5))).length,
      statsNeverFinal: [...statsSeen].filter((key) => !key.startsWith('torn ') && !finals.has(key))
        .length,
      statsSeen: statsSeen.size - tornStats.length,
    }
  }, 60_000)

  it('records the storage persistence answers and quota', async () => {
    observed['persisted'] = await navigator.storage.persisted()
    // Firefox asks the user, so the request may stay pending.
    observed['persist'] = await within(2000, navigator.storage.persist())
    const { quota, usage } = await navigator.storage.estimate()
    observed['estimate'] = { quota, usage }
    expect(typeof quota).toBe('number')
  })
})
