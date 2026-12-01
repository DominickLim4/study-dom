import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import {
  VaultFsError,
  type RecoveryStore,
  type Stat,
  type VaultFS,
  type WriteOptions,
} from '@/platform/types'
import {
  createDrawing,
  readDrawing,
  sameScene,
  serializeDrawing,
  type DrawingElement,
  type DrawingScene,
} from '@/vault'
import { MAX_DRAFT_CHARS, createDrawingDrafts, parseDrawingDraft } from './drafts'
import {
  DRAFT_DELAY_MS,
  DrawingBuffer,
  SAVE_DELAY_MS,
  recoverDrawingBuffer,
  type DrawingBufferOptions,
} from './drawing-buffer'

const now = new Date('2026-12-01T22:10:03.120Z')

function rect(id: string, extra: Record<string, unknown> = {}): DrawingElement {
  return {
    id,
    type: 'rectangle',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    seed: 7,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    ...extra,
  }
}

function scene(...elements: DrawingElement[]): DrawingScene {
  return { elements, files: {} }
}

/**
 * The scene as Excalidraw holds it after loading a file: every element restored with the fields
 * of its version filled in, keys in its own order, counters bumped.
 */
function asEditorHolds(source: DrawingScene): DrawingScene {
  return {
    elements: source.elements.map((element, at) => ({
      locked: false,
      link: null,
      frameId: null,
      ...element,
      index: `a${String(at)}`,
      version: Number(element['version'] ?? 1) + 1,
      versionNonce: 12345,
      updated: 1_800_000_000_000,
    })),
    files: source.files,
  }
}

/** A file system whose writes can be counted, held and made to fail. */
function instrumented(base: VaultFS = createMemoryVaultFS()) {
  let held: Promise<void> | null = null
  let failWith: VaultFsError | null = null
  let inFlight = 0
  let maxInFlight = 0
  const writes: string[] = []
  const fs: VaultFS = {
    ...base,
    list: (...args) => base.list(...args),
    stat: (...args) => base.stat(...args),
    readText: (...args) => base.readText(...args),
    readBytes: (...args) => base.readBytes(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
    async write(path: string, data: string | Uint8Array, opts?: WriteOptions): Promise<Stat> {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      try {
        if (held) await held
        if (failWith) throw failWith
        const stat = await base.write(path, data, opts)
        writes.push(path)
        return stat
      } finally {
        inFlight--
      }
    },
  }
  return {
    fs,
    base,
    writes,
    maxInFlight: () => maxInFlight,
    hold() {
      let release: () => void = () => undefined
      held = new Promise<void>((resolve) => {
        release = resolve
      })
      return () => {
        held = null
        release()
      }
    },
    fail(error: VaultFsError | null) {
      failWith = error
    },
  }
}

let buffers: DrawingBuffer[] = []

async function open(fs: VaultFS, path: string, options: Partial<DrawingBufferOptions> = {}) {
  const buffer = new DrawingBuffer(fs, await readDrawing(fs, path), {
    drafts: null,
    now: () => now,
    ...options,
  })
  buffers.push(buffer)
  return buffer
}

/** A drawing with two rectangles, as another Excalidraw would have written it. */
async function drawingOn(fs: VaultFS): Promise<{ path: string; written: DrawingScene }> {
  const created = await createDrawing(fs)
  const written = scene(rect('r1'), rect('r2', { x: 300 }))
  await fs.write(created.path, serializeDrawing(written))
  return { path: created.path, written }
}

async function onDisk(fs: VaultFS, path: string): Promise<DrawingScene> {
  return (await readDrawing(fs, path)).scene
}

function memoryStore(): RecoveryStore {
  return createMemoryPlatform().recovery('vault')
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  for (const buffer of buffers) buffer.dispose()
  buffers = []
  vi.useRealTimers()
})

describe('opening, looking and closing never write (D1)', () => {
  it('writes nothing for an untouched drawing, even after the editor restores it', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)

    // Excalidraw loads the file and reports it back, filled in and with its counters bumped.
    buffer.rebase(asEditorHolds(written))
    expect(await buffer.flush()).toBe(true)
    await vi.advanceTimersByTimeAsync(10 * SAVE_DELAY_MS)

    expect(io.writes).toEqual([])
    expect(buffer.getView()).toMatchObject({ status: { kind: 'saved' }, unsaved: false })
  })

  it('writes nothing when a change reports the same drawing (selection, pan, zoom, undo)', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    const held = asEditorHolds(written)
    buffer.rebase(held)

    // A selection or a pan leaves the elements as they were; an undo brings them back with
    // their counters bumped again; a deleted element stays in the list, marked.
    buffer.edit({ elements: [...held.elements], files: {} })
    buffer.edit(asEditorHolds(held))
    buffer.edit({ elements: [...held.elements, rect('gone', { isDeleted: true })], files: {} })
    await vi.advanceTimersByTimeAsync(10 * SAVE_DELAY_MS)

    expect(io.writes).toEqual([])
    expect(buffer.getView()).toMatchObject({ status: { kind: 'saved' }, unsaved: false })
    expect(await buffer.flush()).toBe(true)
    expect(io.writes).toEqual([])
  })

  it('does not rewrite a file of another Excalidraw just to normalize it', async () => {
    const io = instrumented()
    const path = 'drawings/de fora.excalidraw'
    const foreign = `{"source":"https://excalidraw.com","type":"excalidraw","version":2,
"elements":[{"type":"ellipse","id":"e1","x":1,"y":2,"width":3,"height":4,"version":9,
"versionNonce":3,"updated":1,"isDeleted":false,"customField":{"z":1,"a":2}}],
"appState":{"viewBackgroundColor":"#fff8e7"},"files":{}}`
    await io.base.write(path, foreign)
    const buffer = await open(io.fs, path)

    // Without the editor's reading (rebase), the same elements with other counters and another
    // key order are the same drawing too.
    const [element] = buffer.getScene().elements
    if (element === undefined) throw new Error('one element')
    const { customField, ...rest } = element
    buffer.edit({ elements: [{ customField, ...rest, version: 10, index: 'a0' }], files: {} })
    await vi.advanceTimersByTimeAsync(10 * SAVE_DELAY_MS)

    expect(io.writes).toEqual([])
    expect((await io.base.readText(path)).text).toBe(foreign)
  })

  it('writes once for a real change, keeping what it does not edit', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    buffer.rebase(asEditorHolds(written))

    const changed = scene(...asEditorHolds(written).elements, rect('r3', { y: 400 }))
    for (let step = 0; step < 20; step++) buffer.edit({ ...changed })
    expect(buffer.getView().status).toEqual({ kind: 'dirty' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    expect(io.writes).toEqual([path])
    expect(sameScene(await onDisk(io.base, path), changed)).toBe(true)
    expect(buffer.getView()).toMatchObject({ status: { kind: 'saved' }, unsaved: false })
    expect(buffer.getView().savedAt).toEqual(now)
  })
})

describe('saving', () => {
  it('runs one write at a time and saves the latest scene after it', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    const release = io.hold()

    buffer.edit(scene(...written.elements, rect('a')))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(buffer.getView().status).toEqual({ kind: 'saving' })
    const latest = scene(...written.elements, rect('a'), rect('b'))
    buffer.edit(latest)
    const flushed = buffer.flush()
    release()
    expect(await flushed).toBe(true)

    expect(io.maxInFlight()).toBe(1)
    expect(io.writes).toEqual([path, path])
    expect(sameScene(await onDisk(io.base, path), latest)).toBe(true)
  })

  it('keeps the scene on a storage error and saves on the next change', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    io.fail(new VaultFsError('quota', path))

    buffer.edit(scene(...written.elements, rect('a')))
    expect(await buffer.flush()).toBe(false)
    expect(buffer.getView()).toMatchObject({
      status: { kind: 'error', code: 'quota' },
      unsaved: true,
    })

    io.fail(null)
    const latest = scene(...written.elements, rect('a'), rect('b'))
    buffer.edit(latest)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(buffer.getView().status).toEqual({ kind: 'saved' })
    expect(sameScene(await onDisk(io.base, path), latest)).toBe(true)
  })
})

describe('two tabs on one drawing (D2)', () => {
  async function twoBuffers() {
    const platform = createMemoryPlatform()
    const [fs1, fs2] = await Promise.all([platform.restoreVault(), platform.restoreVault()])
    if (fs1 === null || fs2 === null) throw new Error('no vault')
    const { path, written } = await drawingOn(fs1)
    const first = await open(fs1, path)
    const second = await open(fs2, path)
    return { fs: fs1, path, written, first, second }
  }

  it('the second save finds the first and stops at a conflict, writing nothing', async () => {
    const { fs, path, written, first, second } = await twoBuffers()
    const mine = scene(...written.elements, rect('first'))
    const theirs = scene(...written.elements, rect('second'))

    first.edit(mine)
    expect(await first.flush()).toBe(true)
    second.edit(theirs)
    expect(await second.flush()).toBe(false)

    expect(second.getView().status.kind).toBe('conflict')
    expect(sameScene(await onDisk(fs, path), mine)).toBe(true)
    // Automatic saving stays stopped while drawing goes on.
    second.edit(scene(...theirs.elements, rect('more')))
    await vi.advanceTimersByTimeAsync(10 * SAVE_DELAY_MS)
    expect(sameScene(await onDisk(fs, path), mine)).toBe(true)
    expect(second.getView().unsaved).toBe(true)
  })

  it('keep mine writes my scene over theirs', async () => {
    const { fs, path, written, first, second } = await twoBuffers()
    first.edit(scene(...written.elements, rect('first')))
    await first.flush()
    const mine = scene(...written.elements, rect('second'))
    second.edit(mine)
    await second.flush()

    await second.keepMine()
    expect(second.getView()).toMatchObject({ status: { kind: 'saved' }, unsaved: false })
    expect(sameScene(await onDisk(fs, path), mine)).toBe(true)
  })

  it('take theirs shows their scene and writes nothing', async () => {
    const { fs, path, written, first, second } = await twoBuffers()
    const theirs = scene(...written.elements, rect('first'))
    first.edit(theirs)
    await first.flush()
    second.edit(scene(...written.elements, rect('second')))
    await second.flush()
    const revision = second.getView().revision

    await second.takeTheirs()
    expect(second.getView()).toMatchObject({ status: { kind: 'saved' }, unsaved: false })
    expect(second.getView().revision).toBe(revision + 1)
    expect(sameScene(second.getScene(), theirs)).toBe(true)
    expect(sameScene(await onDisk(fs, path), theirs)).toBe(true)
  })

  it('keep both puts my scene in a dated copy and shows theirs', async () => {
    const { fs, path, written, first, second } = await twoBuffers()
    const theirs = scene(...written.elements, rect('first'))
    first.edit(theirs)
    await first.flush()
    const mine = scene(...written.elements, rect('second'))
    second.edit(mine)
    await second.flush()

    const copy = await second.keepBoth()
    const pad = (value: number) => String(value).padStart(2, '0')
    const stamp = `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}`
    expect(copy?.path).toBe(`drawings/Desenho (conflito ${stamp}).excalidraw`)
    if (copy === null) throw new Error('a copy')
    expect(sameScene(await onDisk(fs, copy.path), mine)).toBe(true)
    expect(sameScene(await onDisk(fs, path), theirs)).toBe(true)
    expect(sameScene(second.getScene(), theirs)).toBe(true)
    expect(second.getView().status).toEqual({ kind: 'saved' })
  })

  it('a change elsewhere to the same drawing is no conflict', async () => {
    const { fs, path, written, first, second } = await twoBuffers()
    const same = scene(...written.elements, rect('both'))
    first.edit(same)
    await first.flush()
    // The other tab drew the same, with its own counters.
    second.edit({
      elements: same.elements.map((element) => ({ ...element, version: 7 })),
      files: {},
    })
    expect(await second.flush()).toBe(true)
    expect(second.getView().status).toEqual({ kind: 'saved' })
    expect(sameScene(await onDisk(fs, path), same)).toBe(true)
  })
})

describe('following the disk', () => {
  it('reloads a clean buffer, ignores its own write and conflicts an unsaved one', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)

    buffer.edit(scene(...written.elements, rect('mine')))
    await buffer.flush()
    await buffer.checkDisk()
    expect(buffer.getView()).toMatchObject({ status: { kind: 'saved' }, revision: 0 })

    const elsewhere = scene(rect('other'))
    await io.base.write(path, serializeDrawing(elsewhere))
    await buffer.checkDisk()
    expect(buffer.getView().revision).toBe(1)
    expect(sameScene(buffer.getScene(), elsewhere)).toBe(true)

    buffer.edit(scene(rect('other'), rect('mine again')))
    await io.base.write(path, serializeDrawing(scene(rect('third'))))
    await buffer.checkDisk()
    expect(buffer.getView().status.kind).toBe('conflict')
  })

  it('a clean buffer whose file becomes unreadable turns read-only, and never writes', async () => {
    const io = instrumented()
    const { path } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    await io.base.write(path, '{"type":"excalidraw","version":3}')
    await buffer.checkDisk()
    expect(buffer.getView().status).toEqual({ kind: 'unreadable', problem: 'newer-version' })

    buffer.edit(scene(rect('ignored')))
    await vi.advanceTimersByTimeAsync(10 * SAVE_DELAY_MS)
    expect(await buffer.flush()).toBe(true)
    expect(io.writes).toEqual([])
    expect((await io.base.readText(path)).text).toBe('{"type":"excalidraw","version":3}')
  })

  it('an unsaved buffer whose file became unreadable keeps its scene at a conflict', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    buffer.edit(scene(...written.elements, rect('mine')))
    await io.base.write(path, 'garbage')
    await buffer.checkDisk()
    expect(buffer.getView().status).toMatchObject({
      kind: 'conflict',
      theirs: { kind: 'unreadable', problem: 'not-json' },
    })

    await buffer.keepMine()
    expect(buffer.getView().status).toEqual({ kind: 'saved' })
    expect(sameScene(await onDisk(io.base, path), buffer.getScene())).toBe(true)
  })

  it('a missing file stops saving; keep both writes a copy and leaves nothing unsaved', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    const mine = scene(...written.elements, rect('mine'))
    buffer.edit(mine)
    await io.base.remove(path)
    expect(await buffer.flush()).toBe(false)
    expect(buffer.getView().status).toEqual({ kind: 'missing' })
    await buffer.checkDisk()
    expect(buffer.getView().status).toEqual({ kind: 'missing' })

    const copy = await buffer.keepBoth()
    if (copy === null) throw new Error('a copy')
    expect(sameScene(await onDisk(io.base, copy.path), mine)).toBe(true)
    expect(buffer.getView().unsaved).toBe(false)
    expect(await io.base.stat(path)).toBeNull()
  })

  it('discarding a missing drawing forgets the changes', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const buffer = await open(io.fs, path)
    buffer.edit(scene(...written.elements, rect('mine')))
    await io.base.remove(path)
    await buffer.checkDisk()
    buffer.discard()
    expect(buffer.getView().unsaved).toBe(false)
    expect(await buffer.flush()).toBe(true)
    expect(await io.base.stat(path)).toBeNull()
  })
})

describe('the device copy (D4)', () => {
  it('is written shortly after a change, at once on page hide, and dropped once saved', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const store = memoryStore()
    const drafts = createDrawingDrafts(store)
    const buffer = await open(io.fs, path, { drafts })
    const changed = scene(...written.elements, rect('stroke'))

    buffer.edit(changed)
    expect(drafts.list()).toEqual([])
    await vi.advanceTimersByTimeAsync(DRAFT_DELAY_MS)
    expect(buffer.getView().draft).toEqual({ kind: 'kept' })
    const [entry] = drafts.list()
    if (entry === undefined) throw new Error('a draft')
    expect(sameScene(parseDrawingDraft(entry.value).scene, changed)).toBe(true)

    // The page goes away right after one more stroke: the copy is written synchronously.
    const latest = scene(...changed.elements, rect('last'))
    buffer.edit(latest)
    buffer.keepDraftNow()
    const [last] = drafts.list()
    if (last === undefined) throw new Error('a draft')
    expect(sameScene(parseDrawingDraft(last.value).scene, latest)).toBe(true)

    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(buffer.getView()).toMatchObject({ status: { kind: 'saved' }, draft: { kind: 'none' } })
    expect(drafts.list()).toEqual([])
  })

  it('does not copy a scene that does not fit, and says so', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const drafts = createDrawingDrafts(memoryStore())
    const buffer = await open(io.fs, path, { drafts })
    io.hold()

    buffer.edit(scene(...written.elements, rect('small')))
    buffer.keepDraftNow()
    expect(drafts.list()).toHaveLength(1)
    const huge = scene(...written.elements, rect('big', { text: 'x'.repeat(MAX_DRAFT_CHARS) }))
    buffer.edit(huge)
    buffer.keepDraftNow()
    expect(buffer.getView().draft).toEqual({ kind: 'too-large' })
    // The older, smaller copy would no longer be the latest: it goes.
    expect(drafts.list()).toEqual([])
  })

  it('reports a device that refuses the copy', async () => {
    const io = instrumented()
    const { path, written } = await drawingOn(io.base)
    const store = memoryStore()
    const full: RecoveryStore = {
      ...store,
      set: () => {
        throw new VaultFsError('quota')
      },
    }
    const buffer = await open(io.fs, path, { drafts: createDrawingDrafts(full) })
    buffer.edit(scene(...written.elements, rect('a')))
    buffer.keepDraftNow()
    expect(buffer.getView().draft).toEqual({ kind: 'failed', code: 'quota' })
  })

  describe('recovering a page that closed', () => {
    function leftDraft(path: string, base: Stat, left: DrawingScene): string {
      const store = memoryStore()
      createDrawingDrafts(store).write({ v: 1, path, base, scene: left, at: now.toISOString() })
      const [key] = store.keys()
      return store.get(key ?? '') ?? ''
    }

    it('saves the draft when the file is as it was', async () => {
      const io = instrumented()
      const { path, written } = await drawingOn(io.base)
      const base = (await readDrawing(io.base, path)).stat
      const left = scene(...written.elements, rect('after close'))
      const buffer = await recoverDrawingBuffer(io.fs, leftDraft(path, base, left), {
        drafts: null,
      })
      buffers.push(buffer)
      expect(buffer.getView().unsaved).toBe(true)
      expect(await buffer.flush()).toBe(true)
      expect(sameScene(await onDisk(io.base, path), left)).toBe(true)
    })

    it('opens at the conflict when the file changed, and at missing when it is gone', async () => {
      const io = instrumented()
      const { path, written } = await drawingOn(io.base)
      const stale = { size: 1, mtime: 1 }
      const left = scene(...written.elements, rect('after close'))
      const value = leftDraft(path, stale, left)

      const conflict = await recoverDrawingBuffer(io.fs, value, { drafts: null })
      buffers.push(conflict)
      expect(conflict.getView().status.kind).toBe('conflict')
      expect(sameScene(conflict.getScene(), left)).toBe(true)

      await io.base.remove(path)
      const missing = await recoverDrawingBuffer(io.fs, value, { drafts: null })
      buffers.push(missing)
      expect(missing.getView().status).toEqual({ kind: 'missing' })
      expect(io.writes).toEqual([])
    })

    it('refuses a draft that is not one', async () => {
      await expect(
        recoverDrawingBuffer(createMemoryVaultFS(), '{"v":1}', { drafts: null }),
      ).rejects.toThrow()
      await expect(
        recoverDrawingBuffer(
          createMemoryVaultFS(),
          JSON.stringify({
            v: 1,
            path: 'd.excalidraw',
            base: { size: 1, mtime: 1 },
            scene: { elements: [{ id: 'no type' }], files: {} },
            at: '',
          }),
          { drafts: null },
        ),
      ).rejects.toThrow()
    })
  })
})
