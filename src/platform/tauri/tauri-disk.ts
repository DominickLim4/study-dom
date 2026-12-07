import { invoke } from '@tauri-apps/api/core'
import {
  lstat,
  mkdir,
  readDir,
  readFile,
  remove,
  rename,
  watch,
  writeFile,
  type WatchEvent,
} from '@tauri-apps/plugin-fs'
import type { Disk, DiskEvent, DiskKind } from './disk'
import { diskErrorFromMessage } from './disk-errors'

async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw diskErrorFromMessage(error)
  }
}

function kindOf(entry: { isSymlink: boolean; isFile: boolean; isDirectory: boolean }): DiskKind {
  if (entry.isSymlink) return 'link'
  if (entry.isFile) return 'file'
  return entry.isDirectory ? 'dir' : 'other'
}

function eventKind(event: WatchEvent): DiskEvent['kind'] | null {
  // The system lost track of what changed (ERROR_NOTIFY_ENUM_DIR): notify flags it, without paths.
  const flag = (event.attrs as { flag?: unknown } | null | undefined)?.flag
  if (flag === 'rescan' || event.paths.length === 0) return 'rescan'
  const type = event.type
  if (typeof type === 'string') return 'other'
  if ('access' in type) return null
  if ('create' in type) return 'create'
  if ('remove' in type) return 'remove'
  return type.modify.kind === 'rename' ? 'rename' : 'modify'
}

/** How long the watcher waits for a burst of changes to end before reporting it. */
const WATCH_DEBOUNCE_MS = 150

/**
 * The Disk port over Tauri's file system plugin. The plugin checks every path against the scope
 * (the vault folder only), after resolving links, so nothing here can reach outside it.
 */
export function createTauriDisk(): Disk {
  return {
    separator: '\\',
    async lstat(path) {
      try {
        const info = await lstat(path)
        return { kind: kindOf(info), size: info.size, mtime: info.mtime?.getTime() ?? 0 }
      } catch (error) {
        const failure = diskErrorFromMessage(error)
        if (failure.code === 'not-found') return null
        throw failure
      }
    },
    readDir: (path) =>
      guarded(async () =>
        (await readDir(path)).map((entry) => ({ name: entry.name, kind: kindOf(entry) })),
      ),
    readFile: (path) => guarded(() => readFile(path)),
    writeFile: (path, bytes) => guarded(() => writeFile(path, bytes)),
    mkdir: (path) => guarded(() => mkdir(path)),
    rename: (from, to) => guarded(() => rename(from, to)),
    // The plugin's rename replaces what is at `to`; the app's own command never does. It moves
    // only inside the vault folder in use or one picked in this run.
    move: (from, to) =>
      guarded(() => invoke<null>('vault_move', { from, to }).then(() => undefined)),
    remove: (path, { recursive }) => guarded(() => remove(path, { recursive })),
    watch: (path, onEvents) =>
      guarded(() =>
        watch(
          path,
          (event) => {
            const kind = eventKind(event)
            if (kind === 'rescan') onEvents([{ kind, paths: [] }])
            else if (kind !== null) onEvents([{ kind, paths: event.paths }])
          },
          { recursive: true, delayMs: WATCH_DEBOUNCE_MS },
        ),
      ),
  }
}
