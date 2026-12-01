import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type LocalStore, type VaultFS } from '@/platform/types'
import { withHooks } from '@/vault/testing/fs-helpers'
import { InvalidEventError, newAttemptEvent, type AttemptEvent } from './events'
import { LOG_DIR, appendEvent, readEvents } from './log'
import { createEventOutbox, flushOutbox, recordEvent } from './outbox'

// Restriction 31: a finished attempt is never dropped silently. When the vault refuses it, it
// waits in the device's outbox; flushing writes it once, however often it runs.

const DEVICE = 'mac-a1'
const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const FILE = `${LOG_DIR}/${DEVICE}/2026-12.jsonl`

let clock = Date.UTC(2026, 11, 1, 10, 0)
function attempt(device = DEVICE): AttemptEvent {
  clock += 1000
  return newAttemptEvent(
    { problem: VAULT_ID, solution: 'solucao.ts', lang: 'ts', passed: 1, total: 1, durationMs: 1 },
    device,
    new Date(clock),
  )
}

function memoryStore(): LocalStore & { data: Map<string, unknown>; failing: boolean } {
  const data = new Map<string, unknown>()
  const store = {
    data,
    failing: false,
    get: <T>(key: string) => Promise.resolve(structuredClone(data.get(key)) as T | undefined),
    set: (key: string, value: unknown) => {
      if (store.failing) return Promise.reject(new Error('local storage refused'))
      data.set(key, structuredClone(value))
      return Promise.resolve()
    },
    delete: (key: string) => {
      data.delete(key)
      return Promise.resolve()
    },
  }
  return store
}

function refusing(fs: VaultFS): VaultFS {
  return withHooks(fs, {
    beforeWrite: (path) => {
      throw new VaultFsError('quota', path)
    },
  })
}

async function ids(fs: VaultFS): Promise<string[]> {
  return (await readEvents(fs)).events.map((event) => event.id)
}

async function lineCount(fs: VaultFS): Promise<number> {
  return (await fs.readText(FILE)).text.split('\n').filter((line) => line !== '').length
}

describe('event outbox (restriction 31)', () => {
  it('writes the event to the log and leaves nothing waiting', async () => {
    const fs = createMemoryVaultFS()
    const outbox = createEventOutbox(memoryStore(), VAULT_ID)
    const event = attempt()

    expect(await recordEvent(fs, outbox, DEVICE, event)).toEqual({ status: 'written', path: FILE })
    expect(await ids(fs)).toEqual([event.id])
    expect(await outbox.pending()).toEqual([])
  })

  it('keeps an event the vault refused until a flush writes it, once', async () => {
    const fs = createMemoryVaultFS()
    const store = memoryStore()
    const outbox = createEventOutbox(store, VAULT_ID)
    const [a, b] = [attempt(), attempt()]

    expect((await recordEvent(refusing(fs), outbox, DEVICE, a)).status).toBe('queued')
    expect((await recordEvent(refusing(fs), outbox, DEVICE, b)).status).toBe('queued')
    expect(await outbox.pending()).toEqual([a, b])
    expect(await fs.stat(FILE)).toBeNull()

    // The page reloads: a new outbox over the same device store still has them.
    const reopened = createEventOutbox(store, VAULT_ID)
    expect(await flushOutbox(fs, reopened)).toEqual({ written: 2, remaining: 0 })
    expect(await flushOutbox(fs, reopened)).toEqual({ written: 0, remaining: 0 })
    expect(await ids(fs)).toEqual([a.id, b.id])
    expect(await lineCount(fs)).toBe(2)
    expect(store.data.size).toBe(0)
  })

  it('writes nothing again after a crash between appending and clearing the outbox', async () => {
    const fs = createMemoryVaultFS()
    const outbox = createEventOutbox(memoryStore(), VAULT_ID)
    const event = attempt()
    await outbox.add(event)
    await appendEvent(fs, DEVICE, event)

    expect(await flushOutbox(fs, outbox)).toEqual({ written: 1, remaining: 0 })
    expect(await lineCount(fs)).toBe(1)
    expect(await outbox.pending()).toEqual([])
  })

  it('does not duplicate when two pages flush the same outbox at once', async () => {
    const fs = createMemoryVaultFS()
    const store = memoryStore()
    const events = [attempt(), attempt(), attempt()]
    const first = createEventOutbox(store, VAULT_ID)
    for (const event of events) await first.add(event)

    await Promise.all([flushOutbox(fs, first), flushOutbox(fs, createEventOutbox(store, VAULT_ID))])

    expect(await ids(fs)).toEqual(events.map((event) => event.id))
    expect(await lineCount(fs)).toBe(3)
  })

  it('stops at the first failure and keeps that event and the ones after it', async () => {
    const fs = createMemoryVaultFS()
    const outbox = createEventOutbox(memoryStore(), VAULT_ID)
    const events = [attempt(), attempt(), attempt()]
    for (const event of events) await outbox.add(event)
    let writes = 0
    const flaky = withHooks(fs, {
      beforeWrite: (path) => {
        if (++writes === 2) throw new VaultFsError('io', path)
      },
    })

    const result = await flushOutbox(flaky, outbox)

    expect(result).toMatchObject({ written: 1, remaining: 2 })
    expect(result.error).toBeInstanceOf(VaultFsError)
    expect(await outbox.pending()).toEqual(events.slice(1))
  })

  it('writes each waiting event to the folder of its own device', async () => {
    const fs = createMemoryVaultFS()
    const outbox = createEventOutbox(memoryStore(), VAULT_ID)
    const old = attempt('mac-antigo')
    await outbox.add(old)

    await flushOutbox(fs, outbox)

    expect(await fs.stat(`${LOG_DIR}/mac-antigo/2026-12.jsonl`)).not.toBeNull()
  })

  it('hands the event back when neither the vault nor the outbox can keep it', async () => {
    const fs = createMemoryVaultFS()
    const store = memoryStore()
    store.failing = true
    const event = attempt()

    const result = await recordEvent(
      refusing(fs),
      createEventOutbox(store, VAULT_ID),
      DEVICE,
      event,
    )

    expect(result).toMatchObject({ status: 'failed', event })
  })

  it('writes the event even when the outbox cannot hold it', async () => {
    const fs = createMemoryVaultFS()
    const store = memoryStore()
    store.failing = true
    const event = attempt()

    expect((await recordEvent(fs, createEventOutbox(store, VAULT_ID), DEVICE, event)).status).toBe(
      'written',
    )
    expect(await ids(fs)).toEqual([event.id])
  })

  it('adds an event once, and keeps what is not an event untouched', async () => {
    const store = memoryStore()
    const garbage = { not: 'an event' }
    store.data.set(`log-outbox:${VAULT_ID}`, [garbage])
    const outbox = createEventOutbox(store, VAULT_ID)
    const event = attempt()

    await outbox.add(event)
    await outbox.add(event)
    expect(await outbox.pending()).toEqual([event])
    await outbox.remove([event.id])

    expect(store.data.get(`log-outbox:${VAULT_ID}`)).toEqual([garbage])
    expect(createEventOutbox(memoryStore(), 'outro')).not.toBe(outbox)
  })

  it('refuses events of an unknown shape or of another device', async () => {
    const fs = createMemoryVaultFS()
    const outbox = createEventOutbox(memoryStore(), VAULT_ID)
    const event = attempt()
    await expect(recordEvent(fs, outbox, 'outro', event)).rejects.toThrow(InvalidEventError)
    await expect(recordEvent(fs, outbox, DEVICE, { ...event, lang: 'rb' as 'py' })).rejects.toThrow(
      InvalidEventError,
    )
    await expect(outbox.add({ ...event, id: 'x' })).rejects.toThrow(InvalidEventError)
    expect(await outbox.pending()).toEqual([])
  })
})
