import {
  ArrowLeft,
  BookOpen,
  Check,
  Eraser,
  FilePen,
  FolderInput,
  LayoutGrid,
  PanelRightOpen,
  Pencil,
  Play,
  Redo2,
  Save,
  SkipForward,
  Trash2,
  Undo2,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSession, useSessionDraft, useVaultIndex } from '@/session'
import {
  Button,
  ConfirmDialog,
  IconButton,
  MenuItem,
  MenuSeparator,
  Meter,
  MoreMenu,
  Notice,
  Spinner,
} from '@/ui'
import {
  createPlannedTrack,
  openRoadmap,
  planRoadmap,
  readRoadmap,
  roadmapProgress,
  saveRoadmap,
  sameRoadmap,
  RoadmapInputError,
  type IndexedRoadmapNode,
  type IndexedTrack,
  type OpenedRoadmap,
  type ReadRoadmapOptions,
  type Roadmap,
  type RoadmapEdgeStyle,
  type RoadmapLink,
  type RoadmapMark,
  type RoadmapNodeStatus,
} from '@/vault'
import { MoveToCategoryDialog } from './category-dialogs'
import { categoryStrings } from './category-strings'
import { blockItems, trackAt, useTracksData } from './data'
import type { Candidate } from './picker'
import {
  RoadmapCanvas,
  type AddKind,
  type BlockAction,
  type CanvasControls,
  type SelectedLine,
} from './roadmap-canvas'
import {
  addMain,
  addTopic,
  clearPositions,
  defaultStyle,
  hasPositions,
  lineBetween,
  moveNodes,
  moveUnder,
  removeLine,
  removeNodes,
  renameNode,
  setLine,
  subtree,
  updateNode,
  type NewPlace,
} from './roadmap-edit'
import {
  canRedo,
  canUndo,
  pushHistory,
  redo,
  startHistory,
  undo,
  type History,
} from './roadmap-history'
import { readingOrder } from './roadmap-nav'
import { EditPanel, ViewPanel, type MarkBlock, type RefsControl } from './roadmap-panel'
import { roadmapStrings as text } from './roadmap-strings'
import type { TracksServices } from './screens'
import './roadmap.css'

// A roadmap's screen: the map on the canvas, the block's panel, the progress; "Editar" turns the
// same canvas into the editor. The file is read when the screen opens (and again when it changes
// while only being read); the editor works on its own copy, kept for the session, and saves it
// against what it read, never over a file that changed since.

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict' }
  | { kind: 'missing' }

interface EditState {
  opened: OpenedRoadmap
  history: History<Roadmap>
  /** Blocks made in this edit and never saved: their key follows their name. */
  fresh: string[]
  /** The note on converting an old track was read. */
  noticeSeen: boolean
  save: SaveState
}

type Loaded =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; opened: OpenedRoadmap }

export interface RoadmapScreenProps {
  path: VaultPath
  headingRef?: Ref<HTMLHeadingElement> | undefined
  tracksHref: string
  onBack: () => void
  services: TracksServices
}

function inField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName))
  )
}

/** The options a track is read with: an old track's blocks take their items' titles. */
function readOptions(track: IndexedTrack | null): ReadRoadmapOptions {
  if (track === null) return {}
  const titles = new Map(track.items.map((item) => [item.target.toLowerCase(), item.title]))
  return { titleOf: (link) => titles.get(link.target.toLowerCase()) }
}

/**
 * A block's state with `mark` set by hand (see roadmapProgress), from what the index knows: by the
 * mark only in a roadmap, from its items too in an old track.
 */
function statusWith(
  mark: RoadmapMark | null,
  info: IndexedRoadmapNode | undefined,
  format: IndexedTrack['format'],
): RoadmapNodeStatus {
  const done = info?.done ?? 0
  const total = info?.total ?? 0
  const items = [
    ...Array.from({ length: done }, () => 'done' as const),
    ...Array.from({ length: total - done }, () => 'open' as const),
  ]
  const marks = new Map<string, RoadmapMark>(mark === null ? [] : [['k', mark]])
  return (
    roadmapProgress([{ key: 'k', items }], marks, format === 'track' ? 'items' : 'marks').nodes[0]
      ?.status ?? null
  )
}

/** The hand mark the index's state shows (as far as it can tell). */
function markOf(info: IndexedRoadmapNode | undefined): RoadmapMark | null {
  if (info === undefined) return null
  if (info.source === 'mark') return info.status
  return null
}

export function RoadmapScreen({
  path,
  headingRef,
  tracksHref,
  onBack,
  services,
}: RoadmapScreenProps) {
  const vault = useOpenVault()
  const session = useSession()
  const index = useVaultIndex()
  const { data } = useTracksData()
  const track = data.status === 'ready' ? trackAt(data.tracks, path) : null
  const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
  const title = track?.title ?? name

  // ---- reading ---------------------------------------------------------------------------------

  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const titlesKey = track === null ? '' : track.items.map((item) => item.title).join('\n')
  const changeKey = `${String(track?.mtime ?? 0)}:${String(track?.size ?? 0)}:${titlesKey}`
  const trackRef = useRef(track)
  useLayoutEffect(() => {
    trackRef.current = track
  })
  const indexKnown = data.status !== 'loading'
  useEffect(() => {
    if (!indexKnown) return
    let alive = true
    const load = async () => {
      await session.flushPending(path)
      return openRoadmap(vault.fs, path, readOptions(trackRef.current))
    }
    load().then(
      (opened) => {
        if (alive) setLoaded({ status: 'ready', opened })
      },
      () => {
        if (alive) setLoaded({ status: 'error' })
      },
    )
    return () => {
      alive = false
    }
  }, [path, vault, session, changeKey, indexKnown])

  // ---- editing state ---------------------------------------------------------------------------

  const draftKey = `roadmap-edit:${vault.info.vaultId}:${path}`
  const draft = useSessionDraft<EditState | null>(draftKey, () => null)
  const edit = draft.value
  const setEdit = draft.set
  const editing = edit !== null
  const opened = edit?.opened ?? (loaded.status === 'ready' ? loaded.opened : null)
  const roadmap = edit?.history.present ?? opened?.reading.roadmap ?? null
  const dirty = edit !== null && !sameRoadmap(edit.history.present, edit.opened.reading.roadmap)

  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set())
  const [line, setLine_] = useState<SelectedLine | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const canvas = useRef<CanvasControls>(null)
  const [panelKey, setPanelKey] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ keys: string[]; below: number } | null>(null)
  const [leaving, setLeaving] = useState(false)
  /** "Mover para categoria…" is open. */
  const [moving, setMoving] = useState(false)
  const [overrides, setOverrides] = useState<ReadonlyMap<string, RoadmapMark | null>>(new Map())
  const [marking, setMarking] = useState<{ key: string; mark: RoadmapMark | null } | null>(null)

  const focusBlock = useCallback((key: string | null) => {
    if (key === null) return
    setCurrent(key)
    canvas.current?.focus(key)
  }, [])

  // ---- progress --------------------------------------------------------------------------------

  const infos = useMemo(
    () => new Map((track?.nodes ?? []).map((node) => [node.key, node])),
    [track],
  )

  const statuses = useMemo(() => {
    const map = new Map<string, RoadmapNodeStatus>()
    for (const node of roadmap?.nodes ?? []) {
      const info = infos.get(node.key)
      map.set(
        node.key,
        overrides.has(node.key)
          ? statusWith(overrides.get(node.key) ?? null, info, track?.format ?? 'roadmap')
          : (info?.status ?? null),
      )
    }
    return map
  }, [roadmap, infos, overrides, track?.format])

  const progress = useMemo(() => {
    let done = 0
    let total = 0
    let next: string | null = null
    for (const key of roadmap === null ? [] : readingOrder(roadmap)) {
      const status = statuses.get(key) ?? null
      if (status === 'skip') continue
      total++
      if (status === 'done') done++
      else next ??= key
    }
    return { done, total, next }
  }, [roadmap, statuses])

  const nodeTitle = (key: string | null) =>
    key === null ? '' : (roadmap?.nodes.find((node) => node.key === key)?.title ?? key)

  // ---- marks -----------------------------------------------------------------------------------

  const mark = async (key: string, value: RoadmapMark | null) => {
    const id = track?.id
    if (id === undefined) return
    setMarking({ key, mark: value })
    const before = overrides
    setOverrides((previous) => new Map(previous).set(key, value))
    try {
      const result = await services.markNode(id, key, value)
      if (result === 'failed') {
        setOverrides(before)
        services.announce(text.markFailed, 'negative')
      } else if (result === 'queued') services.announce(text.markQueued, 'positive')
    } catch {
      setOverrides(before)
      services.announce(text.markFailed, 'negative')
    } finally {
      setMarking(null)
    }
  }

  // ---- links while reading --------------------------------------------------------------------

  // Linking something to a block (or taking it away) writes the file at once, against what was
  // read; a file changed elsewhere is read again, never overwritten.
  const [linking, setLinking] = useState(false)
  const linkingRef = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const loadedRef = useRef(loaded)
  useLayoutEffect(() => {
    loadedRef.current = loaded
  })

  const reopen = async () => {
    try {
      const fresh = await openRoadmap(vault.fs, path, readOptions(trackRef.current))
      loadedRef.current = { status: 'ready', opened: fresh }
      setLoaded({ status: 'ready', opened: fresh })
    } catch {
      services.announce(text.openFailed, 'negative')
    }
  }

  const saveLinks = async (
    key: string,
    links: RoadmapLink[],
    change: { added?: Candidate; removed?: string },
  ) => {
    const current = loadedRef.current
    if (current.status !== 'ready' || linkingRef.current) return
    linkingRef.current = true
    setLinking(true)
    try {
      await session.flushPending(path)
      const base = current.opened
      const result = await saveRoadmap(
        vault.fs,
        base,
        updateNode(base.reading.roadmap, key, { links }),
      )
      if (result.status === 'saved') {
        const opened: OpenedRoadmap = {
          note: result.note,
          reading: readRoadmap(result.note.body, base.options),
          options: base.options,
        }
        loadedRef.current = { status: 'ready', opened }
        setLoaded({ status: 'ready', opened })
        if (change.added !== undefined) {
          services.announce(text.refAdded(change.added.title), 'positive')
        } else if (change.removed !== undefined) {
          services.announce(text.refRemoved(change.removed), 'positive')
        }
      } else if (result.status === 'missing') {
        services.announce(text.refMissing, 'negative')
      } else {
        services.announce(
          result.status === 'conflict' ? text.refChanged : text.readOnlyWhy,
          'negative',
        )
        await reopen()
      }
    } catch (error) {
      services.announce(
        error instanceof RoadmapInputError ? text.saveInvalid(error.message) : text.saveFailed,
        'negative',
      )
    } finally {
      linkingRef.current = false
      setLinking(false)
    }
  }

  // ---- editing ---------------------------------------------------------------------------------

  const latestEdit = useRef(edit)
  useLayoutEffect(() => {
    latestEdit.current = edit
  })

  const apply = useCallback(
    (change: (roadmap: Roadmap) => Roadmap) => {
      setEdit((previous) => {
        if (previous === null) return previous
        const next = change(previous.history.present)
        if (next === previous.history.present) return previous
        return {
          ...previous,
          history: pushHistory(previous.history, next),
          save:
            previous.save.kind === 'saved' || previous.save.kind === 'error'
              ? { kind: 'idle' }
              : previous.save,
        }
      })
    },
    [setEdit],
  )

  /** Turns the editor on over the file as it is now; the edit's state, or null when it cannot. */
  const startEditing = async (): Promise<EditState | null> => {
    if (opened?.reading.editable !== true) return null
    try {
      await session.flushPending(path)
      const fresh = await openRoadmap(vault.fs, path, readOptions(trackRef.current))
      if (!fresh.reading.editable) {
        setLoaded({ status: 'ready', opened: fresh })
        return null
      }
      const state: EditState = {
        opened: fresh,
        history: startHistory(fresh.reading.roadmap),
        fresh: [],
        noticeSeen: false,
        save: { kind: 'idle' },
      }
      setEdit(state)
      setPanelKey(null)
      setSelection(new Set())
      return state
    } catch {
      services.announce(text.openFailed, 'negative')
      return null
    }
  }

  const stopEditing = useCallback(() => {
    draft.clear()
    setSelection(new Set())
    setLine_(null)
    setRenaming(null)
    setPanelKey(null)
  }, [draft])

  /** Saves the edit; true when what is on the screen is now in the file. */
  const save = async (): Promise<boolean> => {
    const state = latestEdit.current
    if (state === null) return true
    const doc = state.history.present
    if (sameRoadmap(doc, state.opened.reading.roadmap)) {
      setEdit((previous) =>
        previous === null ? previous : { ...previous, save: { kind: 'saved' } },
      )
      return true
    }
    setEdit((previous) =>
      previous === null ? previous : { ...previous, save: { kind: 'saving' } },
    )
    try {
      await session.flushPending(path)
      const result = await saveRoadmap(vault.fs, state.opened, doc)
      if (result.status === 'saved') {
        const opened: OpenedRoadmap = {
          note: result.note,
          reading: readRoadmap(result.note.body, state.opened.options),
          options: state.opened.options,
        }
        setEdit((previous) =>
          previous === null
            ? previous
            : {
                ...previous,
                opened,
                // What was saved reads back as what was edited; keep going from it.
                history: sameRoadmap(opened.reading.roadmap, previous.history.present)
                  ? previous.history
                  : pushHistory(previous.history, opened.reading.roadmap),
                fresh: [],
                save: { kind: 'saved' },
              },
        )
        setLoaded({ status: 'ready', opened })
        return true
      }
      const save: SaveState =
        result.status === 'conflict'
          ? { kind: 'conflict' }
          : result.status === 'missing'
            ? { kind: 'missing' }
            : { kind: 'error', message: text.readOnlyWhy }
      setEdit((previous) => (previous === null ? previous : { ...previous, save }))
      return false
    } catch (error) {
      const message =
        error instanceof RoadmapInputError ? text.saveInvalid(error.message) : text.saveFailed
      setEdit((previous) =>
        previous === null ? previous : { ...previous, save: { kind: 'error', message } },
      )
      return false
    }
  }

  const finish = async () => {
    const changed = dirty
    if (await save()) {
      stopEditing()
      if (changed) services.announce(text.savedNote, 'positive')
    }
  }

  // Leaving the screen while editing saves what can be saved; the rest waits for the return.
  const saveRef = useRef(save)
  useLayoutEffect(() => {
    saveRef.current = save
  })
  useEffect(
    () => () => {
      const state = latestEdit.current
      if (state === null || state.save.kind === 'conflict' || state.save.kind === 'missing') return
      if (sameRoadmap(state.history.present, state.opened.reading.roadmap)) return
      void saveRoadmap(vault.fs, state.opened, state.history.present).then(
        (result) => {
          if (result.status === 'saved') {
            const stored = latestEdit.current
            if (stored === state) draft.clear()
            services.announce(text.savedNote, 'positive')
          }
        },
        () => undefined,
      )
    },
    // Only when the screen goes away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const takeTheirs = async () => {
    try {
      const fresh = await openRoadmap(vault.fs, path, readOptions(trackRef.current))
      setLoaded({ status: 'ready', opened: fresh })
      setEdit({
        opened: fresh,
        history: startHistory(fresh.reading.roadmap),
        fresh: [],
        noticeSeen: true,
        save: { kind: 'idle' },
      })
      setSelection(new Set())
      setPanelKey(null)
    } catch {
      services.announce(text.openFailed, 'negative')
    }
  }

  const keepBoth = async () => {
    const state = latestEdit.current
    if (state === null) return
    try {
      const copyTitle = text.copyTitle(title)
      const created = await createPlannedTrack(
        vault.fs,
        planRoadmap({ title: copyTitle, roadmap: state.history.present }),
      )
      stopEditing()
      services.announce(text.copied(copyTitle), 'positive')
      services.openTrack(created.path, false)
    } catch {
      services.announce(text.copyFailed, 'negative')
    }
  }

  // ---- edit operations -------------------------------------------------------------------------

  const fresh = useMemo(() => new Set(edit?.fresh ?? []), [edit])

  const addFresh = (key: string) => {
    setEdit((previous) =>
      previous === null ? previous : { ...previous, fresh: [...previous.fresh, key] },
    )
  }

  const select = (keys: string[], how: 'replace' | 'toggle' | 'add') => {
    setLine_(null)
    setSelection((previous) => {
      if (how === 'replace') return new Set(keys)
      const next = new Set(previous)
      for (const key of keys) {
        if (how === 'toggle' && next.has(key)) next.delete(key)
        else next.add(key)
      }
      return next
    })
    if (how !== 'replace' || keys.length !== 1) setPanelKey(null)
  }

  const made = (key: string) => {
    addFresh(key)
    setSelection(new Set([key]))
    setLine_(null)
    setPanelKey(key)
    setCurrent(key)
    setRenaming(key)
  }

  const add = (kind: AddKind, key: string) => {
    const doc = latestEdit.current?.history.present
    if (doc === undefined) return
    const node = doc.nodes.find((other) => other.key === key)
    if (node === undefined) return
    let result: { roadmap: Roadmap; key: string }
    if (kind === 'below') result = addMain(doc, { title: text.newBlock, after: key })
    else if (kind === 'left' || kind === 'right')
      result = addTopic(doc, { parent: key, title: text.newTopic, side: kind })
    else if (kind === 'child') result = addTopic(doc, { parent: key, title: text.newTopic })
    else if (node.parent !== undefined)
      result = addTopic(doc, { parent: node.parent, title: text.newTopic, after: key })
    else result = addMain(doc, { title: text.newBlock, after: key })
    apply(() => result.roadmap)
    made(result.key)
  }

  /** Makes a block at a place of the canvas, turning the editor on first when it is off. */
  const createAt = async (place: NewPlace) => {
    const doc = latestEdit.current?.history.present ?? (await startEditing())?.history.present
    if (doc === undefined) return
    // The place was worked out on the map as read; a block it names that is gone from the file
    // read again (changed elsewhere) leaves the new block on the spine, where it was asked.
    const result =
      place.kind === 'main' || !doc.nodes.some((node) => node.key === place.parent)
        ? addMain(doc, {
            title: text.newBlock,
            after: place.kind === 'main' ? place.after : null,
            first: place.kind === 'main' && place.first,
            position: place.position,
          })
        : addTopic(doc, {
            parent: place.parent,
            title: text.newTopic,
            side: place.side,
            position: place.position,
          })
    apply(() => result.roadmap)
    made(result.key)
  }

  /** Renames the block `key`; returns its key afterwards. */
  const rename = (key: string, value: string): string => {
    const doc = latestEdit.current?.history.present
    if (doc === undefined) return key
    const node = doc.nodes.find((other) => other.key === key)
    if (node === undefined || node.title === value) return key
    const result = renameNode(doc, key, value, fresh.has(key))
    apply(() => result.roadmap)
    if (result.key !== key) {
      const swap = (set: ReadonlySet<string>) =>
        new Set([...set].map((other) => (other === key ? result.key : other)))
      setEdit((previous) =>
        previous === null
          ? previous
          : {
              ...previous,
              fresh: previous.fresh.map((other) => (other === key ? result.key : other)),
            },
      )
      setSelection(swap)
      setPanelKey((previous) => (previous === key ? result.key : previous))
      setCurrent((previous) => (previous === key ? result.key : previous))
    }
    return result.key
  }

  const askDelete = (keys: string[]) => {
    const doc = latestEdit.current?.history.present
    if (doc === undefined || keys.length === 0) return
    const all = new Set<string>()
    for (const key of keys) for (const below of subtree(doc, key)) all.add(below)
    const below = all.size - keys.length
    if (below === 0 && keys.length === 1) {
      remove(keys)
      return
    }
    setConfirm({ keys, below })
  }

  const remove = (keys: string[]) => {
    const doc = latestEdit.current?.history.present
    if (doc === undefined) return
    const order = readingOrder(doc)
    const gone = new Set<string>()
    for (const key of keys) for (const below of subtree(doc, key)) gone.add(below)
    const firstGone = order.findIndex((key) => gone.has(key))
    const after = order
      .slice(0, Math.max(0, firstGone))
      .reverse()
      .find((key) => !gone.has(key))
    apply((roadmap) => removeNodes(roadmap, keys))
    setSelection(new Set())
    setPanelKey(null)
    setLine_(null)
    const nextKey = after ?? order.find((key) => !gone.has(key)) ?? null
    if (nextKey !== null) focusBlock(nextKey)
  }

  const connect = (from: string, to: string) => {
    const doc = latestEdit.current?.history.present
    if (doc === undefined) return
    if (lineBetween(doc, from, to) === null) {
      apply((roadmap) => setLine(roadmap, from, to, defaultStyle(roadmap, from, to)))
    }
    setSelection(new Set())
    setPanelKey(null)
    setLine_({ from, to })
  }

  const doUndo = () => {
    setEdit((previous) =>
      previous === null
        ? previous
        : { ...previous, history: undo(previous.history), save: { kind: 'idle' } },
    )
    setRenaming(null)
  }
  const doRedo = () => {
    setEdit((previous) =>
      previous === null
        ? previous
        : { ...previous, history: redo(previous.history), save: { kind: 'idle' } },
    )
    setRenaming(null)
  }

  const onKeyDown = (
    event: Pick<
      KeyboardEvent,
      'ctrlKey' | 'metaKey' | 'shiftKey' | 'key' | 'target' | 'defaultPrevented' | 'preventDefault'
    >,
  ) => {
    const mod = event.ctrlKey || event.metaKey
    if (!editing) {
      // Esc on the map closes the open block's panel.
      if (event.key === 'Escape' && panelKey !== null && !event.defaultPrevented) {
        event.preventDefault()
        setPanelKey(null)
      }
      // "/" goes to the search for linking something to the open block.
      if (
        event.key === '/' &&
        !mod &&
        !event.defaultPrevented &&
        !inField(event.target) &&
        searchRef.current !== null
      ) {
        event.preventDefault()
        searchRef.current.focus()
      }
      return
    }
    const key = event.key.toLowerCase()
    if (mod && key === 's') {
      event.preventDefault()
      if (document.activeElement instanceof HTMLElement && inField(document.activeElement)) {
        document.activeElement.blur()
      }
      setTimeout(() => {
        void save()
      }, 0)
      return
    }
    if (inField(event.target)) return
    if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) {
      event.preventDefault()
      doRedo()
      return
    }
    if (mod && key === 'z') {
      event.preventDefault()
      doUndo()
      return
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && line !== null) {
      event.preventDefault()
      if (
        lineBetween(
          roadmap ?? { nodes: [], edges: [], description: '', extraLines: [] },
          line.from,
          line.to,
        ) === 'extra'
      ) {
        apply((doc) => removeLine(doc, line.from, line.to))
        setLine_(null)
      }
      return
    }
    if (event.key === 'Escape' && (selection.size > 0 || line !== null)) {
      event.preventDefault()
      setSelection(new Set())
      setLine_(null)
      setPanelKey(null)
    }
  }

  // Keys pressed with nothing focused (a block just deleted, a click on the page's margin) still
  // reach the editor.
  const keys = useRef(onKeyDown)
  useLayoutEffect(() => {
    keys.current = onKeyDown
  })
  useEffect(() => {
    if (!editing) return
    const listen = (event: KeyboardEvent) => {
      if (event.target === document.body) keys.current(event)
    }
    document.addEventListener('keydown', listen)
    return () => {
      document.removeEventListener('keydown', listen)
    }
  }, [editing])

  // ---- drawing ---------------------------------------------------------------------------------

  if (loaded.status !== 'ready' && opened === null) {
    return (
      <div className="rm-screen rm-screen-state">
        <BackLink href={tracksHref} onBack={onBack} />
        <h1 ref={headingRef} tabIndex={-1} className="rm-title">
          {title}
        </h1>
        {loaded.status === 'error' ? (
          <Notice tone="warning">
            {data.status === 'ready' && track === null ? text.notFound : text.openFailed}
          </Notice>
        ) : (
          <p className="rm-quiet rm-state" role="status">
            <Spinner size={14} label={null} />
            {text.loading}
          </p>
        )}
      </div>
    )
  }
  if (opened === null || roadmap === null) return null

  const reading = opened.reading
  const panelNode =
    panelKey === null ? undefined : roadmap.nodes.find((node) => node.key === panelKey)
  const itemsOf = (key: string) => blockItems(track, key)
  const refs: RefsControl =
    !reading.editable || track === null
      ? { can: 'no' }
      : reading.format === 'track'
        ? { can: 'old' }
        : {
            can: 'yes',
            index,
            path,
            busy: linking,
            searchRef,
            onLinks: (links, change) => {
              if (panelKey !== null) void saveLinks(panelKey, links, change)
            },
          }
  const marksBlocked: MarkBlock = track?.id === undefined ? 'no-id' : null
  const saveState = edit?.save ?? { kind: 'idle' }
  const statusLine =
    saveState.kind === 'saving'
      ? text.saving
      : saveState.kind === 'saved' && !dirty
        ? text.saved
        : dirty
          ? text.unsaved
          : ''
  const closePanel = () => {
    const key = panelKey
    setPanelKey(null)
    if (editing) setSelection(new Set())
    focusBlock(key)
  }

  // A block's right-click menu: what its panel and the keyboard already do, one row each.
  const blockMenu = (key: string): BlockAction[] => {
    const open: BlockAction = {
      label: text.openBlock,
      icon: <PanelRightOpen aria-hidden="true" />,
      shortcut: 'Enter',
      run: () => {
        setCurrent(key)
        if (editing) select([key], 'replace')
        setPanelKey(key)
        canvas.current?.focus(key)
      },
    }
    if (editing) {
      return [
        open,
        {
          label: text.renameBlock,
          icon: <Pencil aria-hidden="true" />,
          shortcut: 'F2',
          run: () => {
            setSelection(new Set([key]))
            setRenaming(key)
          },
        },
        {
          label: text.delete,
          icon: <Trash2 aria-hidden="true" />,
          shortcut: 'Delete',
          tone: 'danger',
          apart: true,
          run: () => {
            askDelete([key])
          },
        },
      ]
    }
    const actions = [open]
    const info = infos.get(key)
    if (marksBlocked === null && info !== undefined) {
      const now = overrides.has(key) ? (overrides.get(key) ?? null) : markOf(info)
      const byItems = track?.format === 'track' && info.total > 0
      const marks: { value: RoadmapMark | null; label: string; icon: ReactNode }[] = [
        ...(byItems
          ? []
          : [
              {
                value: 'done' as const,
                label: text.menuMarkDone,
                icon: <Check aria-hidden="true" />,
              },
            ]),
        { value: 'doing', label: text.menuMarkDoing, icon: <BookOpen aria-hidden="true" /> },
        { value: 'skip', label: text.menuMarkSkip, icon: <SkipForward aria-hidden="true" /> },
        { value: null, label: text.menuMarkClear, icon: <Eraser aria-hidden="true" /> },
      ]
      marks
        .filter((choice) => choice.value !== now)
        .forEach((choice, at) => {
          actions.push({
            label: choice.label,
            icon: choice.icon,
            apart: at === 0,
            run: () => {
              void mark(key, choice.value)
            },
          })
        })
    }
    if (reading.editable) {
      actions.push({
        label: text.renameBlock,
        icon: <Pencil aria-hidden="true" />,
        apart: true,
        run: () => {
          void startEditing().then((state) => {
            if (state === null) return
            if (!state.history.present.nodes.some((node) => node.key === key)) return
            setSelection(new Set([key]))
            setCurrent(key)
            setRenaming(key)
          })
        },
      })
    }
    return actions
  }

  return (
    <div className="rm-screen" onKeyDown={onKeyDown} data-editing={editing || undefined}>
      <header className="rm-head">
        <BackLink href={tracksHref} onBack={onBack} />
        <div className="rm-head-row">
          <div className="rm-head-main">
            <h1 ref={headingRef} tabIndex={-1} className="rm-title">
              {title}
            </h1>
            <div className="rm-head-meta">
              <div className="rm-head-meter">
                <Meter
                  label={text.progressLabel(title)}
                  value={progress.done}
                  max={progress.total}
                  valueText={text.progress(progress.done, progress.total)}
                />
              </div>
              <span className="rm-quiet rm-count">
                {text.progress(progress.done, progress.total)}
              </span>
              {!editing && progress.next !== null ? (
                <button
                  type="button"
                  className="rm-next-link"
                  onClick={() => {
                    focusBlock(progress.next)
                    setPanelKey(progress.next)
                  }}
                >
                  {text.next(nodeTitle(progress.next))}
                </button>
              ) : null}
            </div>
          </div>
          <div className="rm-head-actions">
            {editing ? (
              <>
                <span className="rm-quiet rm-save-state" role="status">
                  {statusLine}
                </span>
                <IconButton
                  label={text.undo}
                  shortcut="Ctrl+Z"
                  icon={<Undo2 />}
                  disabled={!canUndo(edit.history)}
                  onClick={doUndo}
                />
                <IconButton
                  label={text.redo}
                  shortcut="Ctrl+Shift+Z"
                  icon={<Redo2 />}
                  disabled={!canRedo(edit.history)}
                  onClick={doRedo}
                />
                <Button variant="ghost" onClick={() => void finish()}>
                  {text.finish}
                </Button>
                <Button
                  variant="primary"
                  icon={<Save />}
                  aria-keyshortcuts="Control+S"
                  busy={saveState.kind === 'saving'}
                  onClick={() => void save()}
                >
                  {text.save}
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                icon={<Pencil />}
                disabled={!reading.editable}
                onClick={() => void startEditing()}
              >
                {text.edit}
              </Button>
            )}
            <MoreMenu label={text.more(title)}>
              {editing ? (
                <>
                  <MenuItem
                    icon={<LayoutGrid />}
                    disabled={!hasPositions(roadmap)}
                    onSelect={() => {
                      apply(clearPositions)
                      services.announce(text.arranged, 'positive')
                    }}
                  >
                    {text.arrange}
                  </MenuItem>
                  {dirty ? (
                    <MenuItem
                      tone="danger"
                      onSelect={() => {
                        setLeaving(true)
                      }}
                    >
                      {text.discard}
                    </MenuItem>
                  ) : null}
                  <MenuSeparator />
                </>
              ) : progress.next === null ? null : (
                <MenuItem
                  icon={<Play />}
                  onSelect={() => {
                    focusBlock(progress.next)
                    setPanelKey(progress.next)
                  }}
                >
                  {text.continue}
                </MenuItem>
              )}
              <MenuItem
                icon={<FilePen />}
                onSelect={() => {
                  services.editTrack(path, false)
                }}
              >
                {text.editFile}
              </MenuItem>
              {editing || track === null ? null : (
                <MenuItem
                  icon={<FolderInput />}
                  onSelect={() => {
                    setMoving(true)
                  }}
                >
                  {categoryStrings.moveTo}
                </MenuItem>
              )}
            </MoreMenu>
          </div>
        </div>
        {roadmap.description.trim() === '' ? null : (
          <p className="rm-quiet rm-description">{roadmap.description.trim().split('\n')[0]}</p>
        )}
      </header>

      <div className="rm-notices">
        {!reading.editable ? (
          <Notice tone="warning" title={text.readOnly}>
            <p>{text.readOnlyWhy}</p>
            <ProblemList problems={reading.problems} />
          </Notice>
        ) : null}
        {editing && edit.opened.reading.format === 'track' && !edit.noticeSeen ? (
          <Notice tone="neutral">
            <p>{text.converts}</p>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEdit((previous) =>
                  previous === null ? previous : { ...previous, noticeSeen: true },
                )
              }}
            >
              {text.dismiss}
            </Button>
          </Notice>
        ) : null}
        {saveState.kind === 'conflict' ? (
          <Notice tone="warning" title={text.conflictTitle}>
            <p>{text.conflictBody}</p>
            <div className="rm-notice-actions">
              <Button size="sm" onClick={() => void takeTheirs()}>
                {text.takeTheirs}
              </Button>
              <Button size="sm" onClick={() => void keepBoth()}>
                {text.keepBoth}
              </Button>
            </div>
          </Notice>
        ) : saveState.kind === 'missing' ? (
          <Notice tone="warning" title={text.missingTitle}>
            <p>{text.missingBody}</p>
            <div className="rm-notice-actions">
              <Button size="sm" onClick={() => void keepBoth()}>
                {text.saveCopy}
              </Button>
              <Button size="sm" variant="ghost" onClick={stopEditing}>
                {text.leave}
              </Button>
            </div>
          </Notice>
        ) : saveState.kind === 'error' ? (
          <Notice tone="negative">{saveState.message}</Notice>
        ) : null}
      </div>

      <div className="rm-body">
        <RoadmapCanvas
          title={title}
          roadmap={roadmap}
          statuses={statuses}
          next={editing ? null : progress.next}
          editing={editing}
          canCreate={editing || reading.editable}
          blockMenu={blockMenu}
          selection={selection}
          line={line}
          current={current}
          controls={canvas}
          renaming={renaming}
          onCurrent={setCurrent}
          onOpen={(key) => {
            setPanelKey(key)
            canvas.current?.focus(key)
          }}
          onSelect={select}
          onSelectLine={(next) => {
            setLine_(next)
            setSelection(new Set())
            setPanelKey(null)
          }}
          onBackground={() => {
            setSelection(new Set())
            setLine_(null)
            setPanelKey(null)
          }}
          onMove={(positions) => {
            apply((doc) => moveNodes(doc, positions))
          }}
          onConnect={connect}
          onCreateAt={(place) => void createAt(place)}
          onAdd={add}
          onRenameStart={(key) => {
            setSelection(new Set([key]))
            setRenaming(key)
          }}
          onRename={(key, value) => {
            setRenaming(null)
            const named = value !== null && value.trim() !== '' ? rename(key, value.trim()) : key
            focusBlock(named)
          }}
          onLineStyle={(chosen, style: RoadmapEdgeStyle) => {
            apply((doc) => setLine(doc, chosen.from, chosen.to, style))
          }}
          onLineRemove={(chosen) => {
            apply((doc) => removeLine(doc, chosen.from, chosen.to))
            setLine_(null)
          }}
          onDelete={() => {
            askDelete([...selection])
          }}
        />
        {panelNode === undefined ? null : editing ? (
          <EditPanel
            key={panelNode.key}
            node={panelNode}
            roadmap={roadmap}
            items={itemsOf(panelNode.key)}
            allItems={track?.items ?? []}
            index={index}
            path={path}
            onClose={closePanel}
            onRename={(value) => {
              if (value.trim() !== '') rename(panelNode.key, value.trim())
            }}
            onBody={(body) => {
              apply((doc) => updateNode(doc, panelNode.key, { body }))
            }}
            onSide={(side) => {
              apply((doc) => updateNode(doc, panelNode.key, { side }))
            }}
            onLinks={(links) => {
              apply((doc) => updateNode(doc, panelNode.key, { links }))
            }}
            onResources={(resources) => {
              apply((doc) => updateNode(doc, panelNode.key, { resources }))
            }}
            onMoveUnder={(parent) => {
              apply((doc) => moveUnder(doc, panelNode.key, parent))
            }}
            onLine={(to, style) => {
              apply((doc) => setLine(doc, panelNode.key, to, style))
            }}
            onLineRemove={(to) => {
              apply((doc) => removeLine(doc, panelNode.key, to))
            }}
            onAdd={(kind) => {
              add(kind, panelNode.key)
            }}
            onDelete={() => {
              askDelete([panelNode.key])
            }}
          />
        ) : (
          <ViewPanel
            key={panelNode.key}
            node={panelNode}
            status={statuses.get(panelNode.key) ?? null}
            mark={
              overrides.has(panelNode.key)
                ? (overrides.get(panelNode.key) ?? null)
                : markOf(infos.get(panelNode.key))
            }
            info={infos.get(panelNode.key)}
            byItems={track?.format === 'track' && (infos.get(panelNode.key)?.total ?? 0) > 0}
            items={itemsOf(panelNode.key)}
            allItems={track?.items ?? []}
            refs={refs}
            marks={marksBlocked ?? (infos.has(panelNode.key) ? null : 'unsaved')}
            busy={marking?.key === panelNode.key ? marking.mark : undefined}
            onMark={(value) => void mark(panelNode.key, value)}
            onOpenItem={services.openItem}
            onStudied={(item) => {
              if (item.id !== undefined) void services.markStudied(item.id, item.title)
            }}
            onClose={closePanel}
          />
        )}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        title={
          confirm === null
            ? ''
            : confirm.keys.length === 1
              ? text.deleteTitle(nodeTitle(confirm.keys[0] ?? null), confirm.below)
              : text.deleteManyTitle(confirm.keys.length + confirm.below)
        }
        description={text.deleteBody(confirm?.below ?? 0)}
        confirmLabel={text.deleteConfirm}
        onConfirm={() => {
          if (confirm !== null) remove(confirm.keys)
          setConfirm(null)
        }}
      />
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={text.leaveTitle}
        description={text.leaveBody}
        confirmLabel={text.leave}
        onConfirm={() => {
          setLeaving(false)
          stopEditing()
        }}
      />
      {moving && track !== null ? (
        <MoveToCategoryDialog
          track={track}
          announce={services.announce}
          onClose={() => {
            setMoving(false)
          }}
        />
      ) : null}
    </div>
  )
}

function BackLink({ href, onBack }: { href: string; onBack: () => void }) {
  return (
    <nav className="rm-back" aria-label={text.back}>
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault()
          onBack()
        }}
      >
        <ArrowLeft aria-hidden="true" />
        {text.back}
      </a>
    </nav>
  )
}

function ProblemList({ problems }: { problems: { line: number; message: string }[] }) {
  if (problems.length === 0) return null
  return (
    <ul className="rm-problems">
      {problems.slice(0, 8).map((problem, at) => (
        <li key={at}>
          {text.line(problem.line)}: {problem.message}
        </li>
      ))}
    </ul>
  )
}
