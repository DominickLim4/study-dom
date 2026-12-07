import { describe, expect, it, vi } from 'vitest'
import type { DiskEvent } from './disk'

// What the shell's file watcher sends, as the page receives it.

const plugin = vi.hoisted(() => ({
  send: null as ((event: unknown) => void) | null,
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
  watch: (_path: string, onEvent: (event: unknown) => void) => {
    plugin.send = onEvent
    return Promise.resolve(() => undefined)
  },
}))

const { createTauriDisk } = await import('./tauri-disk')

async function received(event: unknown): Promise<DiskEvent[][]> {
  const batches: DiskEvent[][] = []
  await createTauriDisk().watch('C:\\Estudos', (events) => batches.push(events))
  plugin.send?.(event)
  return batches
}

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
})
