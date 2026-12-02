import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useVaultIndex } from '@/session'
import type { IndexStatus, NoteIssue, TreeEntry, VaultIndex } from '@/vault'
import { buildTree, isNotePath, type TreeNode } from './tree-model'

/** Above this many changed notes in one event, every note's issue is read again at once. */
const ISSUE_BATCH = 40

export type TreeData =
  | { kind: 'loading' }
  | { kind: 'failed'; detail: string }
  | {
      kind: 'ready'
      root: TreeNode
      /** How many entries the vault lists (files and folders), for the empty state. */
      count: number
      status: IndexStatus
    }

/** Progress of a scan is shown at most this often; the tree itself changes only when it changes. */
const STATUS_EVERY_MS = 150

interface Listing {
  entries: TreeEntry[]
  issues: ReadonlyMap<VaultPath, NoteIssue>
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sameEntries(a: readonly TreeEntry[], b: readonly TreeEntry[]): boolean {
  if (a.length !== b.length) return false
  return a.every((entry, at) => {
    const other = b[at]
    return (
      entry.path === other?.path &&
      entry.kind === other.kind &&
      entry.size === other.size &&
      entry.mtime === other.mtime
    )
  })
}

function sameIssues(a: ReadonlyMap<VaultPath, NoteIssue>, b: ReadonlyMap<VaultPath, NoteIssue>) {
  if (a.size !== b.size) return false
  for (const [path, issue] of a) {
    const other = b.get(path)
    if (other?.code !== issue.code || other.message !== issue.message) return false
  }
  return true
}

/**
 * The vault's tree from the index, kept current. The listing is read again when the index reports
 * changed paths, and kept as it was when nothing in it changed; the notes' issues are read only for
 * the notes that changed, so a save while typing does not copy every note's data out of the
 * worker. Progress events of a scan update the status line, never the tree.
 */
export function useTreeData(): TreeData {
  const index = useVaultIndex()
  const [listing, setListing] = useState<{ index: VaultIndex; value: Listing | string } | null>(
    null,
  )
  const [status, setStatus] = useState<{ index: VaultIndex; value: IndexStatus } | null>(null)

  useEffect(() => {
    if (index === null) return
    let alive = true
    let version = 0
    let current: Listing | null = null
    let statusTimer: ReturnType<typeof setTimeout> | null = null
    let pendingStatus: IndexStatus | null = null
    let lastPhase: IndexStatus['phase'] | null = null

    const showStatus = (next: IndexStatus) => {
      pendingStatus = next
      const now = next.phase !== lastPhase
      lastPhase = next.phase
      if (now) {
        if (statusTimer !== null) clearTimeout(statusTimer)
        statusTimer = null
        setStatus({ index, value: next })
        return
      }
      statusTimer ??= setTimeout(() => {
        statusTimer = null
        if (alive && pendingStatus !== null) setStatus({ index, value: pendingStatus })
      }, STATUS_EVERY_MS)
    }

    const publish = (next: Listing, mine: number) => {
      if (!alive || mine !== version) return
      if (
        current !== null &&
        sameEntries(current.entries, next.entries) &&
        sameIssues(current.issues, next.issues)
      ) {
        return
      }
      current = next
      setListing({ index, value: next })
    }

    const readAll = async (mine: number) => {
      const [now, entries] = await Promise.all([index.status(), index.tree()])
      if (!alive || mine !== version) return
      showStatus(now)
      publish({ entries, issues: current?.issues ?? new Map() }, mine)
      if (now.phase !== 'ready') return
      const notes = await index.notes()
      const issues = new Map<VaultPath, NoteIssue>()
      for (const note of notes) if (note.issue !== undefined) issues.set(note.path, note.issue)
      publish({ entries, issues }, mine)
    }

    const readChanged = async (changed: VaultPath[], mine: number) => {
      const entries = await index.tree()
      const notes = changed.filter(isNotePath)
      const metas = await Promise.all(notes.map((path) => index.note(path)))
      const issues = new Map(current?.issues ?? [])
      notes.forEach((path, at) => {
        const issue = metas[at]?.issue
        if (issue === undefined) issues.delete(path)
        else issues.set(path, issue)
      })
      publish({ entries, issues }, mine)
    }

    const run = (work: (mine: number) => Promise<void>) => {
      const mine = ++version
      work(mine).catch((error: unknown) => {
        if (alive && mine === version) setListing({ index, value: describe(error) })
      })
    }

    run(readAll)
    const stop = index.subscribe((event) => {
      const previous = lastPhase
      showStatus(event.status)
      const whole =
        event.changed.includes('') ||
        event.changed.length > ISSUE_BATCH ||
        (previous !== 'ready' && event.status.phase === 'ready')
      if (whole) run(readAll)
      else if (event.changed.length > 0) run((mine) => readChanged(event.changed, mine))
    })
    return () => {
      alive = false
      if (statusTimer !== null) clearTimeout(statusTimer)
      stop()
    }
  }, [index])

  const value = listing !== null && listing.index === index ? listing.value : null
  const root = useMemo(
    () =>
      value === null || typeof value === 'string' ? null : buildTree(value.entries, value.issues),
    [value],
  )
  const currentStatus = status !== null && status.index === index ? status.value : null
  if (typeof value === 'string') return { kind: 'failed', detail: value }
  if (value === null || currentStatus === null) return { kind: 'loading' }
  if (root === null) return { kind: 'loading' }
  return { kind: 'ready', root, count: value.entries.length, status: currentStatus }
}

const expandedKey = (vaultId: string) => `file-tree-expanded:${vaultId}`

interface ExpandedState {
  vaultId: string
  expanded: ReadonlySet<VaultPath>
  loaded: boolean
}

/**
 * The folders open in the tree, remembered on this device for each vault. A change is saved
 * first and shown after, so what the screen shows is what a reload brings back; a failed save
 * still shows, for this session. Overlapping changes end at the last one.
 */
export function useExpandedFolders(
  local: LocalStore,
  vaultId: string,
): {
  expanded: ReadonlySet<VaultPath>
  loaded: boolean
  set: (update: (current: ReadonlySet<VaultPath>) => ReadonlySet<VaultPath>) => void
} {
  const [state, setState] = useState<ExpandedState | null>(null)
  /** The state asked for last; it is ahead of `state` while its save is in flight. */
  const wanted = useRef<ExpandedState | null>(null)

  useEffect(() => {
    let alive = true
    const finish = (paths: string[]) => {
      if (!alive) return
      const previous = wanted.current?.vaultId === vaultId ? wanted.current : null
      // Folders opened while the device answered (the open note revealed) are kept, and only
      // now saved, so they never replace what was remembered.
      const opened = previous?.expanded ?? EMPTY
      const merged = new Set([...paths, ...opened])
      if (opened.size > 0)
        local.set(expandedKey(vaultId), [...merged].sort()).catch(() => undefined)
      const next = { vaultId, expanded: merged, loaded: true }
      wanted.current = next
      setState(next)
    }
    local.get<unknown>(expandedKey(vaultId)).then(
      (stored) => {
        finish(
          Array.isArray(stored)
            ? stored.filter((path): path is string => typeof path === 'string')
            : [],
        )
      },
      () => {
        finish([])
      },
    )
    return () => {
      alive = false
    }
  }, [local, vaultId])

  const mine = state?.vaultId === vaultId ? state : null
  const set = useCallback(
    (update: (current: ReadonlySet<VaultPath>) => ReadonlySet<VaultPath>) => {
      const own = wanted.current?.vaultId === vaultId ? wanted.current : null
      const base = own?.expanded ?? EMPTY
      const next = update(base)
      if (next === base) return
      const loaded = own?.loaded ?? false
      const entry = { vaultId, expanded: next, loaded }
      wanted.current = entry
      // Before the remembered folders are read there is nothing to save over; they are merged in
      // and saved when they arrive.
      if (!loaded) {
        setState(entry)
        return
      }
      void local
        .set(expandedKey(vaultId), [...next].sort())
        .catch(() => undefined)
        .then(() => {
          if (wanted.current === entry) setState(entry)
        })
    },
    [local, vaultId],
  )
  return { expanded: mine?.expanded ?? EMPTY, loaded: mine?.loaded ?? false, set }
}

const EMPTY: ReadonlySet<VaultPath> = new Set()
