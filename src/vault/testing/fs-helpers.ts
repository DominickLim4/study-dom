import { expect } from 'vitest'
import type { Platform, VaultFS, VaultPath, WriteOptions } from '@/platform/types'

/** Two handles on the vault of `platform`, like two tabs of the app. */
export async function twoTabs(platform: Platform): Promise<[VaultFS, VaultFS]> {
  const [tab1, tab2] = await Promise.all([platform.restoreVault(), platform.restoreVault()])
  if (tab1 === null || tab2 === null) throw new Error('the platform has no vault')
  return [tab1, tab2]
}

/** Every path, kind, size, mtime and byte of the vault, as one comparable string. */
export async function fingerprint(fs: VaultFS): Promise<string> {
  const entries = await fs.list('', { recursive: true })
  const lines = await Promise.all(
    entries.map(async (entry) =>
      entry.kind === 'file'
        ? `${entry.path} ${String(entry.size)} ${String(entry.mtime)} ${Array.from((await fs.readBytes(entry.path)).bytes).join(',')}`
        : `${entry.path}/`,
    ),
  )
  return lines.join('\n')
}

/** Asserts that `action` changes no byte or stat and triggers no change event; returns its result. */
export async function expectUntouched<T>(fs: VaultFS, action: () => Promise<T>): Promise<T> {
  const before = await fingerprint(fs)
  const events: VaultPath[][] = []
  const stop = fs.watch((paths) => {
    events.push(paths)
  })
  const result = await action()
  await new Promise((resolve) => setTimeout(resolve, 10))
  stop()
  expect(events).toEqual([])
  expect(await fingerprint(fs)).toBe(before)
  return result
}

/** Text of every file in the vault, keyed by path. */
export async function files(fs: VaultFS): Promise<Record<VaultPath, string>> {
  const result: Record<VaultPath, string> = {}
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind === 'file') result[entry.path] = (await fs.readText(entry.path)).text
  }
  return result
}

export interface Hooks {
  beforeWrite?: (path: VaultPath, opts: WriteOptions | undefined) => Promise<void> | void
  beforeRename?: (from: VaultPath, to: VaultPath) => Promise<void> | void
  beforeRead?: (path: VaultPath) => Promise<void> | void
  beforeRemove?: (path: VaultPath) => Promise<void> | void
}

/** A handle to the same vault that runs `hooks` first, so a test can act like another tab would. */
export function withHooks(fs: VaultFS, hooks: Hooks): VaultFS {
  return {
    list: (dir, opts) => fs.list(dir, opts),
    stat: (path) => fs.stat(path),
    readText: async (path) => {
      await hooks.beforeRead?.(path)
      return fs.readText(path)
    },
    readBytes: async (path) => {
      await hooks.beforeRead?.(path)
      return fs.readBytes(path)
    },
    write: async (path, data, opts) => {
      await hooks.beforeWrite?.(path, opts)
      return fs.write(path, data, opts)
    },
    rename: async (from, to) => {
      await hooks.beforeRename?.(from, to)
      return fs.rename(from, to)
    },
    remove: async (path) => {
      await hooks.beforeRemove?.(path)
      return fs.remove(path)
    },
    watch: (onChange) => fs.watch(onChange),
  }
}
