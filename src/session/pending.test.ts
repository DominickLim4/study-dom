import { describe, expect, it, vi } from 'vitest'
import { createPendingWrites } from './pending'

function deferred() {
  let resolve: (value: boolean) => void = () => undefined
  let reject: (error: unknown) => void = () => undefined
  const promise = new Promise<boolean>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('pending writes registry', () => {
  it('flushes what is registered for a path and waits for it', async () => {
    const pending = createPendingWrites()
    const save = deferred()
    const flush = vi.fn(() => save.promise)
    pending.register('notes/Grafos.md', flush)

    let settled = false
    const flushed = pending.flush('notes/Grafos.md').then((clean) => {
      settled = true
      return clean
    })
    await Promise.resolve()

    expect(flush).toHaveBeenCalledOnce()
    expect(settled).toBe(false)
    save.resolve(true)
    expect(await flushed).toBe(true)
  })

  it('matches the path as the vault does: ignoring case and Unicode form', async () => {
    const pending = createPendingWrites()
    const flush = vi.fn(() => Promise.resolve(true))
    pending.register('notes/Árvore.md', flush)

    await pending.flush('NOTES/Árvore.md')

    expect(flush).toHaveBeenCalledOnce()
  })

  it('leaves other paths alone', async () => {
    const pending = createPendingWrites()
    const mine = vi.fn(() => Promise.resolve(true))
    const other = vi.fn(() => Promise.resolve(true))
    pending.register('a.md', mine)
    pending.register('b.md', other)

    expect(await pending.flush('a.md')).toBe(true)

    expect(mine).toHaveBeenCalledOnce()
    expect(other).not.toHaveBeenCalled()
  })

  it('is clean at once when nothing is pending for the path', async () => {
    const pending = createPendingWrites()
    expect(await pending.flush('nada.md')).toBe(true)
    expect(await pending.flush()).toBe(true)
  })

  it('flushes everything when no path is given', async () => {
    const pending = createPendingWrites()
    const first = vi.fn(() => Promise.resolve(true))
    const second = vi.fn(() => Promise.resolve(true))
    pending.register('a.md', first)
    pending.register('pasta/b.md', second)

    expect(await pending.flush()).toBe(true)

    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
  })

  it('reports unsaved text when a flush could not save it, or failed', async () => {
    const pending = createPendingWrites()
    pending.register('a.md', () => Promise.resolve(true))
    pending.register('b.md', () => Promise.resolve(false))
    pending.register('c.md', () => Promise.reject(new Error('quota')))

    expect(await pending.flush('a.md')).toBe(true)
    expect(await pending.flush('b.md')).toBe(false)
    expect(await pending.flush('c.md')).toBe(false)
    expect(await pending.flush()).toBe(false)
  })

  it('stops flushing what was unregistered, and keeps a second registration for the path', async () => {
    const pending = createPendingWrites()
    const first = vi.fn(() => Promise.resolve(true))
    const second = vi.fn(() => Promise.resolve(true))
    const unregister = pending.register('a.md', first)
    pending.register('a.md', second)

    unregister()
    unregister()
    await pending.flush('a.md')

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
    expect(pending.paths()).toEqual(['a.md'])
  })

  it('flushes everything held inside a folder, and says when some of it stays unsaved', async () => {
    const pending = createPendingWrites()
    const lesson = vi.fn(() => Promise.resolve(false))
    const other = vi.fn(() => Promise.resolve(true))
    const neighbour = vi.fn(() => Promise.resolve(true))
    pending.register('courses/grafos/01.md', lesson)
    pending.register('courses/grafos/assets/notas.md', other)
    pending.register('courses/grafos-2/01.md', neighbour)

    expect(await pending.flush('courses/grafos')).toBe(false)

    expect(lesson).toHaveBeenCalledOnce()
    expect(other).toHaveBeenCalledOnce()
    expect(neighbour).not.toHaveBeenCalled()
  })
})
