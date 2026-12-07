import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useVaultIndex } from '@/session'
import {
  sameMarker,
  type IndexStatus,
  type NoteIssue,
  type NoteMarker,
  type TreeEntry,
  type VaultIndex,
} from '@/vault'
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
  markers: ReadonlyMap<VaultPath, NoteMarker>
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
      entry.mtime === other.mtime &&
      entry.appearance?.icon === other.appearance?.icon &&
      entry.appearance?.color === other.appearance?.color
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

function sameMarkers(
  a: ReadonlyMap<VaultPath, NoteMarker>,
  b: ReadonlyMap<VaultPath, NoteMarker>,
): boolean {
  if (a.size !== b.size) return false
  for (const [path, marker] of a) {
    const other = b.get(path)
    if (other === undefined || !sameMarker(marker, other)) return false
  }
  return true
}

/**
 * The vault's tree from the index, kept current. The listing is read again when the index reports
 * changed paths, and kept as it was when nothing in it changed; the notes' issues and markers are
 * read only for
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
        sameIssues(current.issues, next.issues) &&
        sameMarkers(current.markers, next.markers)
      ) {
        return
      }
      current = next
      setListing({ index, value: next })
    }

    const readAll = async (mine: number) => {
      const now = await index.status()
      // Asked with the listing, not after it: when the index turns ready, the other screens ask
      // for the same list at that moment, and one answer serves them all.
      const listed = now.phase === 'ready' ? index.noteList() : null
      listed?.catch(() => undefined)
      const entries = await index.tree()
      if (!alive || mine !== version) return
      showStatus(now)
      publish(
        { entries, issues: current?.issues ?? new Map(), markers: current?.markers ?? new Map() },
        mine,
      )
      if (listed === null) return
      const notes = await listed
      const issues = new Map<VaultPath, NoteIssue>()
      const markers = new Map<VaultPath, NoteMarker>()
      for (const note of notes) {
        if (note.issue !== undefined) issues.set(note.path, note.issue)
        if (note.marker !== undefined) markers.set(note.path, note.marker)
      }
      publish({ entries, issues, markers }, mine)
    }

    const readChanged = async (changed: VaultPath[], mine: number) => {
      const entries = await index.tree()
      const notes = changed.filter(isNotePath)
      const metas = await Promise.all(notes.map((path) => index.note(path)))
      const issues = new Map(current?.issues ?? [])
      const markers = new Map(current?.markers ?? [])
      notes.forEach((path, at) => {
        const issue = metas[at]?.issue
        if (issue === undefined) issues.delete(path)
        else issues.set(path, issue)
        const marker = metas[at]?.marker
        if (marker === undefined) markers.delete(path)
        else markers.set(path, marker)
      })
      publish({ entries, issues, markers }, mine)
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
      value === null || typeof value === 'string'
        ? null
        : buildTree(value.entries, value.issues, value.markers),
    [value],
  )
  const currentStatus = status !== null && status.index === index ? status.value : null
  if (typeof value === 'string') return { kind: 'failed', detail: value }
  if (value === null || currentStatus === null) return { kind: 'loading' }
  if (root === null) return { kind: 'loading' }
  return { kind: 'ready', root, count: value.entries.length, status: currentStatus }
}

const expandedKey = (vaultId: string, prefix: string) => `${prefix}:${vaultId}`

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
  /** The device key's prefix: another set of paths kept the same way (closed separators). */
  prefix = 'file-tree-expanded',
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
      // Folders opened while the device answered (by hand, or asked for elsewhere) are kept, and
      // only now saved, so they never replace what was remembered.
      const opened = previous?.expanded ?? EMPTY
      const merged = new Set([...paths, ...opened])
      if (opened.size > 0)
        local.set(expandedKey(vaultId, prefix), [...merged].sort()).catch(() => undefined)
      const next = { vaultId, expanded: merged, loaded: true }
      wanted.current = next
      setState(next)
    }
    local.get<unknown>(expandedKey(vaultId, prefix)).then(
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
  }, [local, vaultId, prefix])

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
        .set(expandedKey(vaultId, prefix), [...next].sort())
        .catch(() => undefined)
        .then(() => {
          if (wanted.current === entry) setState(entry)
        })
    },
    [local, vaultId, prefix],
  )
  return { expanded: mine?.expanded ?? EMPTY, loaded: mine?.loaded ?? false, set }
}

const EMPTY: ReadonlySet<VaultPath> = new Set()
