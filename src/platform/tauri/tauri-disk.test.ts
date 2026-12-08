import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopSystem } from '@/platform/types'
import type { DiskEvent } from './disk'

// What the shell's file watcher sends, as the page receives it.

const plugin = vi.hoisted(() => {
  const state: {
    send: ((event: unknown) => void) | null
    call: { name: string; options: unknown } | null
  } = { send: null, call: null }
  return state
})

// The plugin's two watchers: `watch` debounces (2 s unless told otherwise), `watchImmediate` never.
vi.mock('@tauri-apps/plugin-fs', () => {
  const watcher =
    (name: string) => (_path: string, onEvent: (event: unknown) => void, options: unknown) => {
      plugin.send = onEvent
      plugin.call = { name, options }
      return Promise.resolve(() => undefined)
    }
  return { watch: watcher('watch'), watchImmediate: watcher('watchImmediate') }
})

const { createTauriDisk } = await import('./tauri-disk')

async function watching(system: DesktopSystem): Promise<DiskEvent[][]> {
  const batches: DiskEvent[][] = []
  const root = system === 'windows' ? 'C:\\Estudos' : '/Users/ana/Estudos'
  await createTauriDisk(system).watch(root, (events) => batches.push(events))
  return batches
}

async function received(event: unknown): Promise<DiskEvent[][]> {
  const batches = await watching('windows')
  plugin.send?.(event)
  return batches
}

afterEach(() => {
  vi.useRealTimers()
})

describe('tauri disk watcher', () => {
  it('passes on what changed', async () => {
    expect(
      await received({
        type: { create: { kind: 'file' } },
        paths: ['C:\\Estudos\\a.md'],
        attrs: {},
      }),
    ).toEqual([[{ kind: 'create', paths: ['C:\\Estudos\\a.md'] }]])
  })

  it('reports an overflow of the system watcher as a rescan', async () => {
    expect(await received({ type: 'other', paths: [], attrs: { flag: 'rescan' } })).toEqual([
      [{ kind: 'rescan', paths: [] }],
    ])
  })

  it('takes an event without paths for a rescan too', async () => {
    expect(await received({ type: 'any', paths: [], attrs: {} })).toEqual([
      [{ kind: 'rescan', paths: [] }],
    ])
  })

  it('lets the plugin debounce on Windows', async () => {
    await watching('windows')
    expect(plugin.call).toEqual({ name: 'watch', options: { recursive: true, delayMs: 150 } })
  })
})

describe('tauri disk watcher on a Mac', () => {
  it('takes the system events as they come, so a folder renamed elsewhere keeps its old name', async () => {
    await watching('macos')
    expect(plugin.call).toEqual({ name: 'watchImmediate', options: { recursive: true } })
  })

  it('reports them in one batch a moment after the first', async () => {
    vi.useFakeTimers()
    const batches = await watching('macos')
    const rename = { modify: { kind: 'rename', mode: 'any' } }
    plugin.send?.({ type: rename, paths: ['/Users/ana/Estudos/notes'], attrs: {} })
    plugin.send?.({ type: rename, paths: ['/Users/ana/Estudos/arquivo'], attrs: {} })
    plugin.send?.({ type: { access: { kind: 'any' } }, paths: ['/Users/ana/Estudos/a.md'] })
    vi.advanceTimersByTime(149)
    expect(batches).toEqual([])

    vi.advanceTimersByTime(1)
    expect(batches).toEqual([
      [
        { kind: 'rename', paths: ['/Users/ana/Estudos/notes'] },
        { kind: 'rename', paths: ['/Users/ana/Estudos/arquivo'] },
      ],
    ])

    plugin.send?.({ type: 'other', paths: ['/Users/ana/Estudos/x'], attrs: { flag: 'rescan' } })
    vi.advanceTimersByTime(150)
    expect(batches.at(-1)).toEqual([{ kind: 'rescan', paths: [] }])
  })
})
