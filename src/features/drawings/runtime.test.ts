import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRecoveryDevice, createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import {
  createDrawing,
  readDrawing,
  sameScene,
  serializeDrawing,
  type DrawingElement,
  type DrawingScene,
} from '@/vault'
import { createDrawingDrafts } from './buffer/drafts'
import type { DrawingBuffer } from './buffer/drawing-buffer'
import { createDrawingsRuntime, type DrawingNotice, type DrawingsRuntime } from './runtime'

function rect(id: string): DrawingElement {
  return { id, type: 'rectangle', x: 1, y: 2, width: 3, height: 4, version: 1, isDeleted: false }
}

function scene(...ids: string[]): DrawingScene {
  return { elements: ids.map(rect), files: {} }
}

let runtimes: DrawingsRuntime[] = []

function runtimeOn(fs: VaultFS, recovery: ReturnType<typeof createMemoryRecoveryDevice> | null) {
  const pending = new Map<VaultPath, () => Promise<boolean>>()
  const notices: DrawingNotice[] = []
  const runtime = createDrawingsRuntime({
    fs,
    recovery: recovery === null ? null : recovery.openPage().recovery('vault'),
    registerPendingWrite: (path, flush) => {
      pending.set(path, flush)
      return () => {
        pending.delete(path)
      }
    },
  })
  runtime.onNotice((notice) => notices.push(notice))
  runtimes.push(runtime)
  return { runtime, pending, notices }
}

async function opened(runtime: DrawingsRuntime, path: VaultPath, holder: symbol) {
  const result = await runtime.open(path, holder)
  if (result.kind !== 'open') throw new Error(result.kind)
  return result.buffer
}

afterEach(() => {
  for (const runtime of runtimes) runtime.dispose()
  runtimes = []
  vi.useRealTimers()
})

describe('the drawings of a page', () => {
  it('opens a drawing for one screen at a time, saving it when the screen lets go', async () => {
    const fs = createMemoryVaultFS()
    const { path } = await createDrawing(fs)
    const { runtime, pending } = runtimeOn(fs, null)
    const one = Symbol('one')
    const buffer = await opened(runtime, path, one)

    expect(await runtime.open(path, Symbol('two'))).toEqual({ kind: 'elsewhere' })
    expect(await opened(runtime, path, one)).toBe(buffer)
    expect([...pending.keys()]).toEqual([path])

    buffer.edit(scene('a'))
    await runtime.release(path, one)
    expect(sameScene((await readDrawing(fs, path)).scene, scene('a'))).toBe(true)
    expect(pending.size).toBe(0)
    // Let go: the next screen gets a buffer of its own.
    expect(await opened(runtime, path, Symbol('three'))).not.toBe(buffer)
  })

  it('keeps a drawing that could not be saved for the next screen, still registered', async () => {
    const fs = createMemoryVaultFS()
    const { path } = await createDrawing(fs)
    const { runtime, pending } = runtimeOn(fs, null)
    const one = Symbol('one')
    const buffer = await opened(runtime, path, one)
    buffer.edit(scene('mine'))
    await fs.write(path, serializeDrawing(scene('theirs')))
    await runtime.release(path, one)

    expect(buffer.getView().status.kind).toBe('conflict')
    expect(pending.has(path)).toBe(true)
    expect(await pending.get(path)?.()).toBe(false)
    expect(await opened(runtime, path, Symbol('again'))).toBe(buffer)
    expect(await runtime.flushAll()).toBe(false)
  })

  it('follows a change made elsewhere, and creates drawings with unique names', async () => {
    const fs = createMemoryVaultFS()
    const { runtime } = runtimeOn(fs, null)
    const path = await runtime.create()
    expect(await runtime.create('aula')).toBe('aula/Desenho.excalidraw')
    const buffer = await opened(runtime, path, Symbol('screen'))

    await fs.write(path, serializeDrawing(scene('elsewhere')))
    await vi.waitFor(() => {
      expect(sameScene(buffer.getScene(), scene('elsewhere'))).toBe(true)
    })
    expect(buffer.getView().revision).toBe(1)
  })
})

describe('changes left by a page that closed (D4)', () => {
  async function leftBehind(fs: VaultFS, device: ReturnType<typeof createMemoryRecoveryDevice>) {
    const file = await createDrawing(fs)
    const page = device.openPage()
    const drafts = createDrawingDrafts(page.recovery('vault'))
    const write = (left: DrawingScene, stale = false) => {
      drafts.write({
        v: 1,
        path: file.path,
        base: stale ? { size: 1, mtime: 1 } : file.stat,
        scene: left,
        at: '2026-12-01T22:00:00.000Z',
      })
    }
    return { path: file.path, write, close: () => page.close() }
  }

  it('saves them when the file is as they found it', async () => {
    const fs = createMemoryVaultFS()
    const device = createMemoryRecoveryDevice()
    const left = await leftBehind(fs, device)
    left.write(scene('after close'))
    await left.close()

    const { runtime, notices, pending } = runtimeOn(fs, device)
    await runtime.recover()
    expect(notices).toEqual([{ kind: 'recovered', path: left.path }])
    expect(sameScene((await readDrawing(fs, left.path)).scene, scene('after close'))).toBe(true)
    expect(pending.size).toBe(0)
  })

  it('keeps them at the conflict when the file changed, for the drawing to open', async () => {
    const fs = createMemoryVaultFS()
    const device = createMemoryRecoveryDevice()
    const left = await leftBehind(fs, device)
    left.write(scene('after close'), true)
    await left.close()

    const { runtime, notices } = runtimeOn(fs, device)
    await runtime.recover()
    expect(notices).toEqual([{ kind: 'recovery-needs-you', path: left.path }])
    const buffer: DrawingBuffer = await opened(runtime, left.path, Symbol('screen'))
    expect(buffer.getView().status.kind).toBe('conflict')
    expect(sameScene(buffer.getScene(), scene('after close'))).toBe(true)
  })

  it('gives them to the drawing already open here, when it has nothing unsaved', async () => {
    const fs = createMemoryVaultFS()
    const device = createMemoryRecoveryDevice()
    const left = await leftBehind(fs, device)
    left.write(scene('after close'))
    await left.close()

    const { runtime, notices } = runtimeOn(fs, device)
    // The pane was restored on the drawing before the leftovers were adopted.
    const buffer = await opened(runtime, left.path, Symbol('screen'))
    await runtime.recover()
    expect(notices).toEqual([{ kind: 'recovered', path: left.path }])
    expect(buffer.getView()).toMatchObject({ revision: 1, unsaved: false })
    expect(sameScene(buffer.getScene(), scene('after close'))).toBe(true)
    expect(sameScene((await readDrawing(fs, left.path)).scene, scene('after close'))).toBe(true)
  })

  it('opens a drawing from a draft of its own page', async () => {
    const fs = createMemoryVaultFS()
    const device = createMemoryRecoveryDevice()
    const { runtime } = runtimeOn(fs, device)
    const file = await createDrawing(fs)
    // A draft this page holds (adopted earlier), for a drawing not open yet.
    const page = (runtime as unknown as { drafts: ReturnType<typeof createDrawingDrafts> }).drafts
    page.write({ v: 1, path: file.path, base: file.stat, scene: scene('kept'), at: '' })
    const buffer = await opened(runtime, file.path, Symbol('screen'))
    expect(buffer.getView().unsaved).toBe(true)
    expect(await buffer.flush()).toBe(true)
    expect(sameScene((await readDrawing(fs, file.path)).scene, scene('kept'))).toBe(true)
  })
})
