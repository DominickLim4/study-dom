import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError, rejectionOf } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type VaultFS } from '@/platform/types'
import {
  createIndex,
  createMemoryIndexCache,
  whenIdle,
  trackIndexChanges,
  type IndexEvent,
  type VaultIndexHandle,
} from '@/vault'
import { seedDeckSample } from '@/vault/testing/deck-sample'
import { fullSnapshot } from '@/vault/testing/index-helpers'
import { IndexWorkerError, createIndexClient, type WorkerLike } from './index-client'
import { serveIndex, type OpenIndex } from './index-host'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const step of cleanup.splice(0)) step()
})

interface FakeWorker extends WorkerLike {
  terminated: boolean
  fire(type: 'error' | 'messageerror', event: Event): void
}

/** A worker stand-in: `respond` sees what the page posts and can answer through `send`. */
function scriptedWorker(
  respond: (message: unknown, send: (reply: unknown) => void) => void,
): FakeWorker {
  const listeners = new Map<string, ((event: Event) => void)[]>()
  const deliver = (type: string, event: Event) => {
    for (const listener of listeners.get(type) ?? []) listener(event)
  }
  const fake: FakeWorker = {
    terminated: false,
    postMessage: (message) => {
      queueMicrotask(() => {
        if (fake.terminated) return
        respond(structuredClone(message), (reply) => {
          queueMicrotask(() => {
            if (!fake.terminated) deliver('message', new MessageEvent('message', { data: reply }))
          })
        })
      })
    },
    terminate: () => {
      fake.terminated = true
    },
    addEventListener: (type, listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    fire: deliver,
  }
  return fake
}

/** The real host behind a real MessageChannel, in this thread. */
function inProcessWorker(open: OpenIndex): FakeWorker {
  const channel = new MessageChannel()
  const stop = serveIndex(channel.port2, open)
  channel.port1.start()
  channel.port2.start()
  const fake: FakeWorker = {
    terminated: false,
    postMessage: (message) => {
      channel.port1.postMessage(message)
    },
    terminate: () => {
      fake.terminated = true
      stop()
      channel.port1.close()
      channel.port2.close()
    },
    addEventListener: (type, listener) => {
      if (type === 'message') channel.port1.addEventListener('message', listener)
    },
    fire: () => undefined,
  }
  return fake
}

function client(
  createWorker: () => WorkerLike,
  options: { pingIntervalMs?: number; unresponsiveAfterMs?: number } = {},
): VaultIndexHandle {
  const index = createIndexClient({ vaultId: VAULT_ID, createWorker, ...options })
  cleanup.push(() => {
    index.dispose()
  })
  return index
}

async function sampleFs(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write('notes/Grafos.md', '# Grafos\n\nBusca em largura e [[Árvores]]. #estudo\n')
  await fs.write('notes/Árvores.md', 'Ver [[Grafos]].\n- [ ] revisar @due(2026-12-05)\n')
  await fs.write('anexos/x.png', Uint8Array.of(1, 2, 3))
  await fs.write(
    'problems/Dois/problem.md',
    '---\ntype: problem\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4K7\ntitle: Dois\ndifficulty: easy\n---\n',
  )
  await fs.write('problems/Dois/solutions/solucao.py', 'def dois():\n    return 2\n')
  const attempt = {
    v: 1,
    id: '01JE5Z1AXRQ2N4V6B8D0F2H4K8',
    at: '2026-12-01T10:00:00.000Z',
    device: 'mac',
    type: 'attempt',
    problem: '01JE5Z1AXRQ2N4V6B8D0F2H4K7',
    solution: 'solucao.py',
    lang: 'py',
    passed: 3,
    total: 3,
    durationMs: 60000,
  }
  await fs.write('.studydom/log/mac/2026-12.jsonl', `${JSON.stringify(attempt)}\n`)
  await seedDeckSample(fs)
  return fs
}

function coreOn(fs: VaultFS): VaultIndexHandle {
  const index = createIndex(fs, VAULT_ID, createMemoryIndexCache(), { settleMs: 0, maxSettleMs: 0 })
  cleanup.push(() => {
    index.dispose()
  })
  return index
}

async function readyOf(index: VaultIndexHandle): Promise<void> {
  await expect.poll(async () => (await index.status()).phase).toBe('ready')
}

describe('index client and worker host', () => {
  it('answers like the index itself and forwards its events', async () => {
    const fs = await sampleFs()
    const direct = coreOn(fs)
    await whenIdle(direct)
    const remote = client(() => inProcessWorker(() => Promise.resolve(coreOn(fs))))
    const events: IndexEvent[] = []
    remote.subscribe((event) => events.push(event))
    await readyOf(remote)

    const snapshot = await fullSnapshot(remote)
    expect(snapshot).toEqual(await fullSnapshot(direct))
    expect(snapshot.deckDetails.map((deck) => deck?.cardList.length)).toEqual([3, 3, 4])
    expect(await remote.deck('flashcards/Nada', '2026-12-02T12:00:00.000Z')).toBeNull()
    expect(snapshot.profile.totals).toMatchObject({ problemsSolved: 1, packs: 3 })
    const newest = await remote.profileHistory(null, 1)
    expect(newest.total).toBe(snapshot.history.total)
    const older = await remote.profileHistory(newest.next, 200)
    expect(older.days.flatMap((day) => day.entries)).toHaveLength(newest.total - 1)
    expect((await remote.profile('2026-12-02T12:00:00.000Z')).totals).toEqual(
      snapshot.profile.totals,
    )
    expect(await remote.problems()).toMatchObject([
      {
        path: 'problems/Dois/problem.md',
        title: 'Dois',
        status: 'solved',
        attempts: 1,
        solutions: [{ path: 'problems/Dois/solutions/solucao.py', lang: 'py' }],
      },
    ])

    await fs.write('notes/Filas.md', 'Filas e [[Grafos]].')
    await expect
      .poll(() => events.some((event) => event.changed.includes('notes/Filas.md')))
      .toBe(true)
    expect((await remote.backlinks('notes/Grafos.md')).map((link) => link.from)).toEqual([
      'notes/Filas.md',
      'notes/Árvores.md',
    ])
  })

  it('keeps the code, path and message of a storage error across the boundary', async () => {
    const base = coreOn(createMemoryVaultFS())
    const failing: VaultIndexHandle = {
      status: () => base.status(),
      tree: () => base.tree(),
      note: () => Promise.reject(new VaultFsError('io', 'notes/a.md', { detail: 'disco' })),
      notes: () => base.notes(),
      noteList: () => base.noteList(),
      byId: (id) => base.byId(id),
      backlinks: (path) => base.backlinks(path),
      resolveLink: (target, from) => base.resolveLink(target, from),
      search: () => Promise.reject(new TypeError('consulta inválida')),
      rebuild: () => base.rebuild(),
      catalog: () => base.catalog(),
      tasks: () => base.tasks(),
      problems: () => base.problems(),
      patterns: (now, timeZone) => base.patterns(now, timeZone),
      courses: () => base.courses(),
      reviewQueue: (now, timeZone) => base.reviewQueue(now, timeZone),
      tracks: () => base.tracks(),
      activity: (now, timeZone) => base.activity(now, timeZone),
      decks: (now, timeZone) => base.decks(now, timeZone),
      deck: (dir, now, timeZone) => base.deck(dir, now, timeZone),
      profile: (now, timeZone) => base.profile(now, timeZone),
      profileHistory: (cursor, limit, timeZone) => base.profileHistory(cursor, limit, timeZone),
      readings: () => base.readings(),
      questions: () => base.questions(),
      health: () => base.health(),
      marks: (lesson) => base.marks(lesson),
      subscribe: (listener) => base.subscribe(listener),
      dispose: () => {
        base.dispose()
      },
    }
    const remote = client(() => inProcessWorker(() => Promise.resolve(failing)))

    const error = await rejectionOf(remote.note('notes/a.md'))
    expect(error).toBeInstanceOf(VaultFsError)
    expect(error).toMatchObject({
      code: 'io',
      path: 'notes/a.md',
      message: 'io (notes/a.md): disco',
    })
    expect(await rejectionOf(remote.search('x'))).toMatchObject({
      name: 'TypeError',
      message: 'consulta inválida',
    })
  })

  it('reports an index that could not open, and fails calls with its error', async () => {
    const remote = client(() =>
      inProcessWorker(() =>
        Promise.reject(new VaultFsError('unavailable', undefined, { detail: 'outro vault' })),
      ),
    )

    await expect.poll(async () => (await remote.status()).errorCode).toBe('unavailable')
    expect(await remote.status()).toMatchObject({ phase: 'error' })
    await expectVaultFsError(remote.notes(), 'unavailable')
  })

  it('refuses malformed requests at the worker', async () => {
    const channel = new MessageChannel()
    serveIndex(channel.port2, () => Promise.resolve(coreOn(createMemoryVaultFS())))
    const replies: unknown[] = []
    channel.port1.addEventListener('message', (event) => replies.push(event.data))
    channel.port1.start()
    channel.port2.start()
    cleanup.push(() => {
      channel.port1.close()
      channel.port2.close()
    })

    channel.port1.postMessage({ kind: 'call', id: 1, method: 'notes', args: [] })
    channel.port1.postMessage({ kind: 'init', vaultId: 'não é um ulid' })
    channel.port1.postMessage({ kind: 'init', vaultId: VAULT_ID })
    channel.port1.postMessage({ kind: 'call', id: 2, method: 'note', args: [42] })
    channel.port1.postMessage({ kind: 'call', id: 3, method: 'apagarTudo', args: [] })
    channel.port1.postMessage({ algo: 'estranho' })
    channel.port1.postMessage({ kind: 'call', id: 4, method: 'search', args: ['x', -1] })
    channel.port1.postMessage({ kind: 'call', id: 5, method: 'tree', args: [] })

    await expect.poll(() => replies.length).toBeGreaterThanOrEqual(5)
    const byId = new Map(
      replies.map((reply) => [(reply as { id?: number }).id, reply as { kind: string }]),
    )
    expect(byId.get(1)).toMatchObject({
      kind: 'failure',
      error: { message: expect.stringContaining('not initialized') as unknown },
    })
    expect(byId.get(2)).toMatchObject({ kind: 'failure' })
    expect(byId.get(3)).toMatchObject({
      kind: 'failure',
      error: { message: 'malformed request to the index worker' },
    })
    expect(byId.get(4)).toMatchObject({ kind: 'failure' })
    expect(byId.get(5)).toMatchObject({ kind: 'result', value: [] })
  })

  it('treats an unreadable message from the worker as a crash', async () => {
    let fake: FakeWorker | undefined
    const remote = client(() => {
      fake = scriptedWorker((message, send) => {
        const request = message as { kind: string; id?: number; method?: string }
        if (request.method === 'notes') send({ kind: 'result', id: request.id, value: 'texto' })
        if (request.method === 'tree') send({ estranho: true })
      })
      return fake
    })
    const events: IndexEvent[] = []
    remote.subscribe((event) => events.push(event))

    expect(await rejectionOf(remote.notes())).toBeInstanceOf(IndexWorkerError)
    expect((await remote.status()).phase).toBe('idle')
    const pending = remote.backlinks('a.md')
    expect(await rejectionOf(remote.tree())).toBeInstanceOf(IndexWorkerError)
    expect(await rejectionOf(pending)).toBeInstanceOf(IndexWorkerError)
    expect(await remote.status()).toMatchObject({ phase: 'error', errorCode: 'worker' })
    expect(events.at(-1)).toMatchObject({ changed: [''], status: { phase: 'error' } })
    expect(fake?.terminated).toBe(true)
    expect(await rejectionOf(remote.notes())).toBeInstanceOf(IndexWorkerError)
  })

  it('surfaces a failing or unloadable worker as an error status', async () => {
    let fake: FakeWorker | undefined
    const remote = client(() => {
      fake = scriptedWorker(() => undefined)
      return fake
    })
    const pending = remote.notes()
    await Promise.resolve()

    fake?.fire('error', Object.assign(new Event('error'), { message: 'Uncaught SyntaxError' }))

    const error = await rejectionOf(pending)
    expect(error).toBeInstanceOf(IndexWorkerError)
    expect((error as Error).message).toContain('Uncaught SyntaxError')
    expect(await remote.status()).toMatchObject({ phase: 'error', errorCode: 'worker' })
    expect(fake?.terminated).toBe(true)
  })

  it('stops waiting for a worker that does not answer', async () => {
    let fake: FakeWorker | undefined
    const remote = client(
      () => {
        fake = scriptedWorker(() => undefined)
        return fake
      },
      { pingIntervalMs: 5, unresponsiveAfterMs: 30 },
    )

    const error = await rejectionOf(remote.notes())

    expect(error).toBeInstanceOf(IndexWorkerError)
    expect((error as Error).message).toContain('stopped answering')
    expect(await remote.status()).toMatchObject({ phase: 'error', errorCode: 'worker' })
    expect(fake?.terminated).toBe(true)
  })

  it('keeps a slow but living worker', async () => {
    const remote = client(
      () =>
        scriptedWorker((message, send) => {
          const request = message as { kind: string; id: number }
          if (request.kind === 'ping') send({ kind: 'pong', id: request.id })
          if (request.kind === 'call') {
            setTimeout(() => {
              send({ kind: 'result', id: request.id, value: [] })
            }, 80)
          }
        }),
      { pingIntervalMs: 5, unresponsiveAfterMs: 30 },
    )

    expect(await remote.notes()).toEqual([])
    expect((await remote.status()).phase).toBe('idle')
  })

  it('rejects pending calls on dispose, stops the worker and goes quiet', async () => {
    let fake: FakeWorker | undefined
    let send: ((reply: unknown) => void) | undefined
    const remote = client(() => {
      fake = scriptedWorker((_message, reply) => {
        send = reply
      })
      return fake
    })
    const events: IndexEvent[] = []
    remote.subscribe((event) => events.push(event))
    const pending = remote.search('grafos')
    await expect.poll(() => send).toBeDefined()

    remote.dispose()

    await expectVaultFsError(pending, 'unavailable')
    await expectVaultFsError(remote.tree(), 'unavailable')
    expect(fake?.terminated).toBe(true)
    send?.({ kind: 'event', changed: ['a.md'], status: { phase: 'ready', indexed: 1, total: 1 } })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(events).toEqual([])
    remote.dispose()
  })
})

describe('calls in flight', () => {
  /** Lets the worker stand-in see what the page posted so far. */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

  /** A call whose answer does not matter (it may be rejected when the test ends). */
  const ignore = (call: Promise<unknown>) => {
    call.catch(() => undefined)
  }

  /** A worker that holds every call until the test answers it, and counts them by method. */
  function heldWorker() {
    const calls: { id: number; method: string; args: unknown[] }[] = []
    let send: (reply: unknown) => void = () => undefined
    const worker = scriptedWorker((message, reply) => {
      send = reply
      const request = message as { kind: string; id: number; method: string; args: unknown[] }
      if (request.kind === 'call') calls.push(request)
    })
    const answer = (id: number, value: unknown) => {
      send({ kind: 'result', id, value })
    }
    const event = (changed: string[], phase: 'scanning' | 'ready' = 'ready') => {
      send({ kind: 'event', changed, status: { phase, indexed: 1, total: 1 } })
    }
    return {
      worker,
      calls,
      answer,
      event,
      fail: (id: number) => {
        send({ kind: 'failure', id, error: { name: 'Error', message: 'falhou' } })
      },
    }
  }

  const note = { path: 'notes/a.md', title: 'a', mtime: 1 }

  it('joins the same call made while one is in flight', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)

    const first = remote.notes()
    const second = remote.notes()
    await expect.poll(() => held.calls.length).toBe(1)
    held.answer(held.calls[0]?.id ?? 0, [note])

    expect(await first).toEqual([note])
    expect(await second).toEqual([note])
    expect(held.calls).toHaveLength(1)
  })

  it('does not join calls with other arguments, nor rebuilds', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)

    ignore(remote.backlinks('a.md'))
    ignore(remote.backlinks('b.md'))
    ignore(remote.rebuild())
    ignore(remote.rebuild())

    await expect.poll(() => held.calls.length).toBe(4)
  })

  it('asks again after an event that names a change, not after progress', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)
    await tick()
    held.event([''])
    await expect.poll(async () => (await remote.status()).phase).toBe('ready')

    ignore(remote.notes())
    await expect.poll(() => held.calls.length).toBe(1)
    held.event([], 'scanning')
    await expect.poll(async () => (await remote.status()).phase).toBe('scanning')
    ignore(remote.notes())
    await Promise.resolve()
    expect(held.calls).toHaveLength(1)

    held.event(['notes/a.md'])
    await expect.poll(async () => (await remote.status()).phase).toBe('ready')
    ignore(remote.notes())
    await expect.poll(() => held.calls.length).toBe(2)
  })

  it('asks again once the call in flight is answered', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)

    const first = remote.notes()
    await expect.poll(() => held.calls.length).toBe(1)
    held.answer(held.calls[0]?.id ?? 0, [])
    await first
    ignore(remote.notes())

    await expect.poll(() => held.calls.length).toBe(2)
  })

  it('rejects every caller of a joined call that failed', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)

    const first = remote.notes()
    const second = remote.notes()
    await expect.poll(() => held.calls.length).toBe(1)
    held.fail(held.calls[0]?.id ?? 0)

    expect(await rejectionOf(first)).toMatchObject({ message: 'falhou' })
    expect(await rejectionOf(second)).toMatchObject({ message: 'falhou' })
  })

  it('keeps the calls made while the index opens across its first ready', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)

    const first = remote.noteList()
    await tick()
    held.event([], 'scanning')
    held.event([''])
    await expect.poll(async () => (await remote.status()).phase).toBe('ready')
    const second = remote.noteList()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(held.calls).toHaveLength(1)
    held.answer(held.calls[0]?.id ?? 0, [note])

    expect(await first).toEqual([note])
    expect(await second).toEqual([note])
    expect(held.calls).toHaveLength(1)
  })

  it('asks again for the tree when the index opens: it answered from the listing', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)

    ignore(remote.tree())
    await tick()
    held.event([], 'scanning')
    held.event([''])
    await expect.poll(async () => (await remote.status()).phase).toBe('ready')
    ignore(remote.tree())

    await expect.poll(() => held.calls.length).toBe(2)
  })

  it('asks again at the end of a later scan: meanwhile the index answers from the old picture', async () => {
    const held = heldWorker()
    const remote = client(() => held.worker)
    await tick()
    held.event([''])
    await expect.poll(async () => (await remote.status()).phase).toBe('ready')

    ignore(remote.noteList())
    held.event([], 'scanning')
    held.event([''])
    await expect.poll(async () => (await remote.status()).phase).toBe('ready')
    ignore(remote.noteList())

    await expect.poll(() => held.calls.length).toBe(2)
  })

  it('has the worker compute a listing once when several readers ask while the index opens', async () => {
    const fs = createMemoryVaultFS()
    for (let at = 0; at < 40; at++)
      await fs.write(
        `notes/n${String(at)}.md`,
        `# n${String(at)}
`,
      )
    let computed = 0
    const counted = (inner: VaultIndexHandle): VaultIndexHandle =>
      new Proxy(inner, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target)
          if (typeof value !== 'function') return value
          return (...args: unknown[]) => {
            if (key === 'noteList') computed++
            return (value as (...args: unknown[]) => unknown).apply(target, args)
          }
        },
      })
    const remote = client(() =>
      inProcessWorker(() =>
        Promise.resolve(
          counted(
            createIndex(fs, VAULT_ID, createMemoryIndexCache(), {
              progressIntervalMs: 0,
              readConcurrency: 2,
            }),
          ),
        ),
      ),
    )
    // Each reader as useIndexData reads: once at the start, again for each change it is told of.
    const answers: number[] = []
    for (let reader = 0; reader < 3; reader++) {
      const changes = trackIndexChanges()
      const read = () => {
        remote.noteList().then(
          (list) => answers.push(list.length),
          () => undefined,
        )
      }
      read()
      remote.subscribe((event) => {
        if (changes(event)) read()
      })
    }

    await expect.poll(() => answers.length).toBe(6)
    expect(answers).toEqual([40, 40, 40, 40, 40, 40])
    expect(computed).toBe(1)
  })
})
