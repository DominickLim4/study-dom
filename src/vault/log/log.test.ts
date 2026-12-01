import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { expectUntouched, twoTabs, withHooks } from '@/vault/testing/fs-helpers'
import { InvalidEventError, newAttemptEvent, type AttemptEvent, type LogEvent } from './events'
import {
  LOG_DIR,
  MAX_APPEND_ATTEMPTS,
  MAX_LINE_BYTES,
  appendEvent,
  logFilePath,
  mergeEvents,
  parseLog,
  readEvents,
} from './log'

// Q3: two tabs appending to the same log file both land, and nothing already written changes.
// Q4: a corrupt line, a duplicate (conflict copy) or a future version never breaks reading nor
// counts twice.

const DEVICE = 'mac-a1'
const PROBLEM = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const FILE = `${LOG_DIR}/${DEVICE}/2026-12.jsonl`
const encoder = new TextEncoder()

let clock = Date.UTC(2026, 11, 1, 10, 0)
function attempt(fields: Partial<AttemptEvent> = {}, device = DEVICE): AttemptEvent {
  clock += 1000
  return {
    ...newAttemptEvent(
      {
        problem: PROBLEM,
        solution: 'solucao.py',
        lang: 'py',
        passed: 2,
        total: 3,
        durationMs: 5000,
      },
      device,
      new Date(clock),
    ),
    ...fields,
  }
}

function line(event: LogEvent): string {
  return `${JSON.stringify(event)}\n`
}

async function bytesOf(fs: VaultFS, path: VaultPath): Promise<number[]> {
  return Array.from((await fs.readBytes(path)).bytes)
}

async function linesOf(fs: VaultFS, path: VaultPath = FILE): Promise<string[]> {
  return (await fs.readText(path)).text.split('\n').filter((text) => text !== '')
}

describe('event log: appending (Q3)', () => {
  it('creates the month file of the event and writes one JSON line ending in LF', async () => {
    const fs = createMemoryVaultFS()
    const event = attempt()

    const result = await appendEvent(fs, DEVICE, event)

    expect(result).toMatchObject({ status: 'appended', path: FILE })
    expect((await fs.readText(FILE)).text).toBe(line(event))
  })

  it('picks the month from the UTC time of the event', async () => {
    const fs = createMemoryVaultFS()
    const late = attempt({ at: '2026-12-31T23:59:59.999Z' })
    const early = attempt({ at: '2027-01-01T00:00:00.000Z' })

    await appendEvent(fs, DEVICE, late)
    await appendEvent(fs, DEVICE, early)

    expect(await linesOf(fs, `${LOG_DIR}/${DEVICE}/2026-12.jsonl`)).toEqual([JSON.stringify(late)])
    expect(await linesOf(fs, `${LOG_DIR}/${DEVICE}/2027-01.jsonl`)).toEqual([JSON.stringify(early)])
  })

  it('keeps both lines when two tabs append to the same file at the same moment', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())
    const first = attempt()
    const second = attempt()
    await appendEvent(tab1, DEVICE, attempt())
    let interleaved = false
    // Tab 2 appends after tab 1 has read the file and before tab 1 writes it.
    const racing = withHooks(tab1, {
      beforeWrite: async () => {
        if (interleaved) return
        interleaved = true
        expect((await appendEvent(tab2, DEVICE, second)).status).toBe('appended')
      },
    })

    const result = await appendEvent(racing, DEVICE, first)

    expect(result.status).toBe('appended')
    const ids = (await linesOf(tab1)).map((text) => (JSON.parse(text) as LogEvent).id)
    expect(ids).toHaveLength(3)
    expect(ids.slice(1)).toEqual([second.id, first.id])
  })

  it('lands every one of many appends started at once from two tabs', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())
    const events = Array.from({ length: 12 }, () => attempt())

    const results = await Promise.all(
      events.map((event, index) => appendEvent(index % 2 === 0 ? tab1 : tab2, DEVICE, event)),
    )

    expect(results.map((result) => result.status)).toEqual(events.map(() => 'appended'))
    const ids = (await linesOf(tab1)).map((text) => (JSON.parse(text) as LogEvent).id)
    expect(ids.sort()).toEqual(events.map((event) => event.id).sort())
  })

  it('writes back every byte already in the file, whatever it holds', async () => {
    const fs = createMemoryVaultFS()
    const existing = new Uint8Array([
      0xef,
      0xbb,
      0xbf, // a byte order mark
      ...encoder.encode(`${JSON.stringify(attempt())}\r\n`), // a CRLF line
      0xc3,
      0x28,
      0x0a, // a line that is not UTF-8
      ...encoder.encode('{"truncado":'), // no line break at the end
    ])
    await fs.write(FILE, existing)
    const event = attempt()

    await appendEvent(fs, DEVICE, event)

    expect(await bytesOf(fs, FILE)).toEqual([
      ...existing,
      0x0a, // the line break the file lacked, so the old last line stays a line of its own
      ...encoder.encode(line(event)),
    ])
  })

  it('adds no line break before the new line when the file ends with one (LF or CRLF)', async () => {
    const fs = createMemoryVaultFS()
    const crlf = encoder.encode(`${JSON.stringify(attempt())}\r\n`)
    await fs.write(FILE, crlf)
    const event = attempt()

    await appendEvent(fs, DEVICE, event)

    expect(await bytesOf(fs, FILE)).toEqual([...crlf, ...encoder.encode(line(event))])
  })

  it('writes nothing when the file already holds the event, so retrying never duplicates', async () => {
    const fs = createMemoryVaultFS()
    const event = attempt()
    await appendEvent(fs, DEVICE, event)

    const again = await expectUntouched(fs, () => appendEvent(fs, DEVICE, event))

    expect(again).toEqual({ status: 'present', path: FILE })
  })

  it('appends an event whose id only appears in a corrupt line', async () => {
    const fs = createMemoryVaultFS()
    const event = attempt()
    await fs.write(FILE, `${JSON.stringify({ ...event, v: 'x' })}\n`)

    expect((await appendEvent(fs, DEVICE, event)).status).toBe('appended')
    expect(await linesOf(fs)).toHaveLength(2)
  })

  it('starts over each time another writer changes the file first', async () => {
    const fs = createMemoryVaultFS()
    const others = Array.from({ length: 5 }, () => attempt())
    let next = 0
    const busy = withHooks(fs, {
      beforeWrite: async (path) => {
        const other = others[next++]
        if (other !== undefined)
          await fs.write(
            path,
            `${(await fs.readText(path).catch(() => ({ text: '' }))).text}${line(other)}`,
          )
      },
    })
    const event = attempt()

    expect((await appendEvent(busy, DEVICE, event)).status).toBe('appended')
    expect(await linesOf(fs)).toEqual([...others, event].map((e) => JSON.stringify(e)))
  })

  it('gives up after MAX_APPEND_ATTEMPTS rounds, returning the event instead of throwing', async () => {
    const fs = createMemoryVaultFS()
    let rounds = 0
    const restless = withHooks(fs, {
      beforeWrite: async (path) => {
        rounds++
        await fs.write(path, line(attempt()))
      },
    })
    const event = attempt()

    const result = await appendEvent(restless, DEVICE, event)

    expect(result).toMatchObject({ status: 'failed', path: FILE, event })
    expect(rounds).toBe(MAX_APPEND_ATTEMPTS)
  })

  it('returns a storage failure with the event, never throwing it away', async () => {
    const fs = createMemoryVaultFS()
    const full = withHooks(fs, {
      beforeWrite: () => {
        throw new VaultFsError('quota', FILE)
      },
    })
    const event = attempt()

    const result = await appendEvent(full, DEVICE, event)

    expect(result).toMatchObject({ status: 'failed', event })
    expect(result.status === 'failed' && result.error).toBeInstanceOf(VaultFsError)
    expect(await fs.stat(FILE)).toBeNull()
  })

  it('refuses, by throwing, an event of an unknown shape, of another device or a bad device id', async () => {
    const fs = createMemoryVaultFS()
    const event = attempt()
    await expect(appendEvent(fs, DEVICE, { ...event, passed: 4 })).rejects.toThrow(
      InvalidEventError,
    )
    await expect(appendEvent(fs, DEVICE, { ...event, at: '2026-12-01' })).rejects.toThrow(
      InvalidEventError,
    )
    await expect(appendEvent(fs, 'outro', event)).rejects.toThrow(InvalidEventError)
    for (const bad of ['', '../x', 'a/b', 'CON', '.oculto', 'x'.repeat(65)]) {
      await expect(appendEvent(fs, bad, { ...event, device: bad })).rejects.toThrow(
        InvalidEventError,
      )
      expect(() => logFilePath(bad, event.at)).toThrow(VaultFsError)
    }
    expect(await fs.list('')).toEqual([])
  })
})

describe('event log: reading (Q4)', () => {
  it('reads nothing from a vault without a log', async () => {
    expect(await readEvents(createMemoryVaultFS())).toEqual({
      events: [],
      skipped: [],
      duplicates: 0,
    })
  })

  it('skips and reports every line that is not an event, keeping the events around it', async () => {
    const fs = createMemoryVaultFS()
    const [a, b, c] = [attempt(), attempt(), attempt()]
    const lines = [
      JSON.stringify(a), // 1
      '{"v":1,"id":', // 2 truncated
      'not json', // 3
      '', // 4 blank: neither an event nor reported
      '[1,2]', // 5 not an object
      JSON.stringify({ ...a, id: '01JE5Z1AXRQ2N4V6B8D0F2H4K9', type: 'review' }), // 6 unknown type
      JSON.stringify({ ...a, id: '01JE5Z1AXRQ2N4V6B8D0F2H4KA', v: 2 }), // 7 future version
      JSON.stringify({ ...a, id: '01JE5Z1AXRQ2N4V6B8D0F2H4KB', passed: 5 }), // 8 impossible
      JSON.stringify({ ...c, v: undefined }), // 9 no version
      `${JSON.stringify(b)}\r`, // 10 CRLF line
      `{"pad":"${'x'.repeat(MAX_LINE_BYTES)}"}`, // 11 too long
      '   ', // 12 blank
    ]
    const bytes = new Uint8Array([
      ...encoder.encode(`${lines.join('\n')}\n`),
      0xff,
      0xfe,
      0x0a, // 13 not UTF-8
      ...encoder.encode(JSON.stringify(c)), // 14 the last line, without a line break
    ])
    await fs.write(FILE, bytes)

    const read = await expectUntouched(fs, () => readEvents(fs))

    expect(read.events.map((event) => event.id)).toEqual([a.id, b.id, c.id])
    expect(read.skipped.map(({ line, reason }) => `${String(line)} ${reason}`)).toEqual([
      '2 json',
      '3 json',
      '5 shape',
      '6 shape',
      '7 version',
      '8 shape',
      '9 shape',
      '11 too-long',
      '13 encoding',
    ])
    expect(read.skipped.every((skip) => skip.path === FILE)).toBe(true)
  })

  it('counts an event once when a conflict copy of the file repeats it', async () => {
    const fs = createMemoryVaultFS()
    const [a, b, c] = [attempt(), attempt(), attempt()]
    await fs.write(FILE, line(a) + line(b))
    // What a sync service leaves behind: the same month twice, one with an extra event.
    await fs.write(`${LOG_DIR}/${DEVICE}/2026-12 (1).jsonl`, line(a) + line(b) + line(c))
    await fs.write(`${LOG_DIR}/${DEVICE}/2026-12.jsonl.tmp`, line(attempt()))

    const read = await readEvents(fs)

    expect(read.events).toEqual([a, b, c])
    expect(read.duplicates).toBe(2)
  })

  it('orders the events of every device by time, then id', async () => {
    const fs = createMemoryVaultFS()
    const at = '2026-12-01T12:00:00.000Z'
    const early = attempt({ at: '2026-12-01T08:00:00.000Z' }, 'win-b2')
    const tieLow = attempt({ at, id: '01JE5Z1AXRQ2N4V6B8D0F2H4K1' }, 'win-b2')
    const tieHigh = attempt({ at, id: '01JE5Z1AXRQ2N4V6B8D0F2H4K2' })
    const late = attempt({ at: '2026-12-02T00:00:00.000Z' })
    const older = attempt({ at: '2026-11-30T23:00:00.000Z' })
    await fs.write(FILE, line(late) + line(tieHigh))
    await fs.write(`${LOG_DIR}/${DEVICE}/2026-11.jsonl`, line(older))
    await fs.write(`${LOG_DIR}/win-b2/2026-12.jsonl`, line(tieLow) + line(early))

    expect((await readEvents(fs)).events).toEqual([older, early, tieLow, tieHigh, late])
  })

  it('reports a file it cannot read and reads the others', async () => {
    const fs = createMemoryVaultFS()
    const event = attempt()
    await fs.write(FILE, line(event))
    await fs.write(`${LOG_DIR}/outro/2026-12.jsonl`, line(attempt({}, 'outro')))
    const failing = withHooks(fs, {
      beforeRead: (path) => {
        if (path.startsWith(`${LOG_DIR}/outro/`)) throw new VaultFsError('io', path)
      },
    })

    const read = await readEvents(failing)

    expect(read.events).toEqual([event])
    expect(read.skipped).toEqual([
      { path: `${LOG_DIR}/outro/2026-12.jsonl`, line: 0, reason: 'unreadable' },
    ])
  })

  it('throws when the vault itself is gone', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(FILE, line(attempt()))
    const gone = withHooks(fs, {
      beforeRead: () => {
        throw new VaultFsError('unavailable')
      },
    })
    await expect(readEvents(gone)).rejects.toThrow(VaultFsError)
  })

  it('reads back exactly what was appended, line by line', () => {
    const events = [attempt(), attempt({ rating: 'hard' }), attempt({ passed: 3, total: 3 })]
    const bytes = encoder.encode(events.map(line).join(''))
    expect(parseLog(bytes, FILE)).toEqual({ events, skipped: [] })
    expect(mergeEvents([events, events.slice(1)])).toEqual({ events, duplicates: 2 })
  })
})
