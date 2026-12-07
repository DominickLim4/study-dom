import { CalendarDays, ChevronLeft, FilePlus2, FileText, Search, Shapes, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  type Ref,
} from 'react'
import type { VaultFS, VaultPath } from '@/platform/types'
import { useIndexData, useOpenVault, useVaultIndex } from '@/session'
import { useNotesTreeLayout } from '@/session/personal'
import { Button, EmptyState, IconButton, MenuItem, MoreMenu, Notice } from '@/ui'
import { useEntrance } from '@/ui/motion'
import type {
  IndexStatus,
  NoteMarker,
  NoteListItem,
  NotesTreeLayout,
  SearchHit,
  TextRange,
  VaultIndex,
} from '@/vault'
import type { FileActions } from '@/features/notes/files/actions'
import { appDragPath, endAppDrag, startAppDrag } from '@/features/notes/files/app-drag'
import { DRAG_KIND_TYPE, DRAG_TYPE } from '@/features/notes/files/FileTree'
import { FolderGlyph } from '@/features/notes/files/FolderGlyph'
import { hueColor } from '@/features/notes/files/folder-icons'
import { MarkerSign } from '@/features/notes/files/MarkerSign'
import { arrangeNotesTree } from '@/features/notes/files/tree-arrange'
import { useTreeData } from '@/features/notes/files/tree-data'
import { findNode, viewTree, type TreeKind, type TreeNode } from '@/features/notes/files/tree-model'
import { notesStrings } from '@/features/notes/strings'
import {
  canDropInto,
  folderContents,
  folderShelves,
  markedNotes,
  recentNotes,
  type Shelf,
} from './entry-model'
import { changedWhen } from './changed-when'
import { ExcerptCache } from './excerpts'
import { folderTrail } from './NoteView'
import { noteSnippet } from './snippet'
import './notes-entry.css'

const text = notesStrings.recent
const words = notesStrings.entry
const RECENT = 8
const MARKED = 6
/** Notes listed in an opened folder; past this the search finds the rest. */
const FOLDER_NOTES = 100
const SEARCH_DELAY_MS = 120
const EMPTY_LAYOUT: NotesTreeLayout = { sections: [], loose: [] }

function folderOf(path: VaultPath): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

interface Listing {
  status: IndexStatus
  notes: NoteListItem[]
}

// ---- excerpts ----------------------------------------------------------------------------------

/** Excerpts read this session, by vault, path and change time (see excerpts.ts). */
const excerpts = new ExcerptCache()

/** The excerpt of each of `notes`, read from the vault after the list shows (a few at a time). */
function useExcerpts(
  fs: VaultFS,
  vault: string,
  notes: readonly { path: VaultPath; mtime: number }[],
): (path: VaultPath, mtime: number) => string | undefined {
  const [, setRead] = useState(0)
  const wanted = notes
    .filter((note) => !excerpts.has(vault, note.path, note.mtime))
    .map((note) => `${note.path}\u0000${String(note.mtime)}`)
    .join('\u0001')
  useEffect(() => {
    if (wanted === '') return
    let alive = true
    const missing = wanted.split('\u0001').map((key) => {
      const [path = '', mtime = '0'] = key.split('\u0000')
      return { path, mtime: Number(mtime) }
    })
    void Promise.all(
      missing.map(async ({ path, mtime }) => {
        try {
          const { text: body } = await fs.readText(path)
          excerpts.set(vault, path, mtime, noteSnippet(body))
        } catch {
          // Gone or unreadable: the row shows without an excerpt.
          excerpts.set(vault, path, mtime, '')
        }
      }),
    ).then(() => {
      if (alive) setRead((count) => count + 1)
    })
    return () => {
      alive = false
    }
  }, [fs, vault, wanted])
  return (path, mtime) => excerpts.get(vault, path, mtime)
}

// ---- search ------------------------------------------------------------------------------------

type Found = { query: string; hits: SearchHit[] } | null

function useSearch(index: VaultIndex | null, query: string): Found {
  const [found, setFound] = useState<Found>(null)
  const wanted = query.trim()
  useEffect(() => {
    if (wanted === '' || index === null) return
    let alive = true
    const timer = setTimeout(() => {
      index.search(wanted, 30).then(
        (hits) => {
          if (alive) setFound({ query: wanted, hits })
        },
        () => {
          if (alive) setFound({ query: wanted, hits: [] })
        },
      )
    }, SEARCH_DELAY_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [index, wanted])
  // The results of the search before are never shown for this one: "Buscando…" until it answers.
  return found?.query === wanted ? found : null
}

/** The excerpt with the words the search matched marked. */
function Marked({ value, ranges }: { value: string; ranges: readonly TextRange[] }) {
  const pieces: ReactNode[] = []
  let at = 0
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  for (const range of sorted) {
    if (range.end <= at || range.start >= value.length) continue
    const start = Math.max(at, range.start)
    if (start > at) pieces.push(value.slice(at, start))
    pieces.push(<mark key={start}>{value.slice(start, range.end)}</mark>)
    at = range.end
  }
  if (at < value.length) pieces.push(value.slice(at))
  return <>{pieces}</>
}

// ---- pieces ------------------------------------------------------------------------------------

function dragNote(event: DragEvent<HTMLElement>, path: VaultPath) {
  startAppDrag(path)
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData(DRAG_TYPE, path)
  event.dataTransfer.setData(DRAG_KIND_TYPE, 'note')
  event.dataTransfer.setData('text/plain', path)
}

interface NoteRowProps {
  path: VaultPath
  title: string
  href: string
  marker: NoteMarker | undefined
  when: string
  excerpt?: ReactNode
  /** The folder is said under the title, except in a folder's own list. */
  folder?: boolean
}

function NoteRow({ path, title, href, marker, when, excerpt, folder = true }: NoteRowProps) {
  const place = folderOf(path)
  return (
    <li>
      <a
        className="notes-recent-row entry-note"
        href={href}
        draggable
        onDragStart={(event) => {
          dragNote(event, path)
        }}
        onDragEnd={endAppDrag}
      >
        <FileText className="notes-recent-icon" aria-hidden="true" />
        <span className="notes-recent-name">
          <span className="entry-note-title">
            <span className="notes-recent-title">{title}</span>
            <MarkerSign marker={marker} />
          </span>
          {folder ? (
            <span className="notes-recent-folder">
              {place === '' ? text.root : folderTrail(place)}
            </span>
          ) : null}
          {excerpt === undefined || excerpt === '' ? null : (
            <span className="entry-excerpt">{excerpt}</span>
          )}
        </span>
        <span className="notes-recent-when">{when}</span>
      </a>
    </li>
  )
}

function CardIcon({ node }: { node: TreeNode }) {
  if (node.fixed === 'daily') return <CalendarDays aria-hidden="true" />
  if (node.fixed === 'drawings') return <Shapes aria-hidden="true" />
  return <FolderGlyph appearance={node.appearance} className="entry-card-glyph" />
}

interface CardsProps {
  folders: readonly TreeNode[]
  now: number
  dropAt: VaultPath | null
  stagger: boolean
  onOpen: (folder: TreeNode) => void
  onDragAt: (folder: VaultPath | null) => void
  onDropInto: (folder: VaultPath, entry: { path: VaultPath; kind: TreeKind }) => void
  /** What the index has at `path`; null when it knows nothing there. */
  kindOf: (path: VaultPath) => TreeKind | null
}

/** True for a drag this page started: only those are dropped on a card. */
function isAppDrag(event: DragEvent<HTMLElement>): boolean {
  return appDragPath() !== null && event.dataTransfer.types.includes(DRAG_TYPE)
}

/** Folders as cards: open on a click, take a note dropped on them. */
function FolderCards({
  folders,
  now,
  dropAt,
  stagger,
  onOpen,
  onDragAt,
  onDropInto,
  kindOf,
}: CardsProps) {
  return (
    <ul className="entry-cards" data-stagger={stagger || undefined}>
      {folders.map((folder) => {
        const color = folder.appearance?.color ?? null
        const style = (color === null ? {} : { '--card-hue': hueColor(color) }) as CSSProperties
        return (
          <li key={folder.path}>
            <button
              type="button"
              className="entry-card ui-lift"
              data-folder-card={folder.path}
              data-hue={color ?? undefined}
              data-drop-target={dropAt === folder.path || undefined}
              style={style}
              title={folder.path}
              onClick={() => {
                onOpen(folder)
              }}
              onDragEnter={(event) => {
                if (!isAppDrag(event)) return
                event.preventDefault()
                onDragAt(folder.path)
              }}
              onDragOver={(event) => {
                if (!isAppDrag(event)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                if (dropAt !== folder.path) onDragAt(folder.path)
              }}
              onDragLeave={(event) => {
                const into = event.relatedTarget
                if (into instanceof Node && event.currentTarget.contains(into)) return
                onDragAt(null)
              }}
              onDrop={(event) => {
                // Only what was dragged from this page, as the index knows it: what the drag
                // itself says about the path and its kind is not taken.
                const path = appDragPath()
                if (path === null || path === '') return
                if (event.dataTransfer.getData(DRAG_TYPE) !== path) return
                event.preventDefault()
                onDragAt(null)
                endAppDrag()
                const kind = kindOf(path)
                if (kind === null) return
                const entry = { path, kind }
                if (canDropInto(entry, folder.path)) onDropInto(folder.path, entry)
              }}
            >
              <span className="entry-card-tile" aria-hidden="true">
                <CardIcon node={folder} />
              </span>
              <span className="entry-card-name">{folder.name}</span>
              <span className="entry-card-meta">
                <span>{folder.notes === 0 ? words.emptyFolder : text.count(folder.notes)}</span>
                {folder.latest > 0 ? (
                  <span>{words.lastChange(changedWhen(folder.latest, now))}</span>
                ) : null}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// ---- the screen --------------------------------------------------------------------------------

export interface NotesEntryProps {
  headingRef: Ref<HTMLHeadingElement>
  noteHref: (path: VaultPath) => string
  creating: boolean
  /** Creates a note, in `dir` when given (the folder open on the entry). */
  onCreate: (dir?: VaultPath) => void
  onDaily: () => void
  fs: VaultFS
  files: FileActions
}

/**
 * The notes area with no note open: a search, the folders as cards (grouped by the tree's
 * separators), the pinned and important notes and the notes changed last with an excerpt. A
 * card opens its folder here; a note dragged onto a card moves into that folder.
 */
export function NotesEntry({
  headingRef,
  noteHref,
  creating,
  onCreate,
  onDaily,
  fs,
  files,
}: NotesEntryProps) {
  const read = useCallback(async (index: VaultIndex): Promise<Listing> => {
    const [status, notes] = await Promise.all([index.status(), index.noteList()])
    return { status, notes }
  }, [])
  const listing = useIndexData(read)
  const index = useVaultIndex()
  const vaultId = useOpenVault().info.vaultId
  const tree = useTreeData()
  const layoutState = useNotesTreeLayout().state
  const layout = layoutState.status === 'ready' ? layoutState.value : EMPTY_LAYOUT
  const arranged = useMemo(
    () =>
      tree.kind === 'ready'
        ? arrangeNotesTree(viewTree(tree.root, 'notes'), layout, {
            pinned: notesStrings.files.sections.pinned,
          })
        : null,
    [tree, layout],
  )
  const shelves = useMemo<Shelf[]>(
    () => (arranged === null ? [] : folderShelves(arranged)),
    [arranged],
  )
  const [rebuilding, setRebuilding] = useState(false)
  const [query, setQuery] = useState('')
  const found = useSearch(index, query)
  const [openFolder, setOpenFolder] = useState<VaultPath | null>(null)
  const [dropAt, setDropAt] = useState<VaultPath | null>(null)
  /** The card to give the focus back to when the folder it opened closes. */
  const returnTo = useRef<VaultPath | null>(null)
  const folderHeading = useRef<HTMLHeadingElement>(null)
  const ids = useId()
  // The clock for "há 5 minutos", read once per visit.
  const [now] = useState(() => Date.now())

  const contents = useMemo(
    () => (arranged === null || openFolder === null ? null : folderContents(arranged, openFolder)),
    [arranged, openFolder],
  )
  const notes = listing.status === 'ready' ? listing.value.notes : null
  const recent = useMemo(() => (notes === null ? [] : recentNotes(notes, RECENT)), [notes])
  const marked = useMemo(() => (notes === null ? [] : markedNotes(notes, MARKED)), [notes])
  const titles = useMemo(
    () => new Map((notes ?? []).map((note) => [note.path, note] as const)),
    [notes],
  )
  const excerptOf = useExcerpts(
    fs,
    vaultId,
    contents === null ? recent : contents.notes.slice(0, RECENT),
  )
  const ready = listing.status === 'ready' && tree.kind === 'ready'
  const entering = useEntrance(ready)

  const open = (folder: TreeNode) => {
    returnTo.current ??= folder.path
    setOpenFolder(folder.path)
  }
  const close = () => {
    setOpenFolder(null)
  }
  // Opening a folder takes the focus to its name; closing it, back to its card.
  useLayoutEffect(() => {
    if (openFolder !== null) {
      folderHeading.current?.focus()
      return
    }
    const back = returnTo.current
    returnTo.current = null
    if (back === null) return
    document
      .querySelector<HTMLElement>(`[data-folder-card="${CSS.escape(back)}"]`)
      ?.focus({ preventScroll: false })
  }, [openFolder])

  const kindOf = (path: VaultPath): TreeKind | null =>
    tree.kind === 'ready' ? (findNode(tree.root, path)?.kind ?? null) : null

  const dropInto = (folder: VaultPath, entry: { path: VaultPath; kind: TreeKind }) => {
    // The move reports itself on the status line (and offers to undo); nothing else to say here.
    void files.move(entry.path, entry.kind, folder)
  }

  const cards = (folders: readonly TreeNode[], stagger: boolean) => (
    <FolderCards
      folders={folders}
      now={now}
      dropAt={dropAt}
      stagger={stagger}
      onOpen={open}
      onDragAt={setDropAt}
      onDropInto={dropInto}
      kindOf={kindOf}
    />
  )

  const howtoId = useId()
  const howto = (
    <section className="notes-howto" aria-labelledby={howtoId}>
      <h2 id={howtoId}>{text.howto.title}</h2>
      <dl>
        {text.howto.items.map((item) => (
          <div key={item.key}>
            <dt>
              <kbd>{item.key}</kbd>
            </dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )

  let content: ReactNode
  const failed =
    listing.status === 'error' ||
    (listing.status === 'ready' &&
      listing.value.status.phase === 'error' &&
      listing.value.notes.length === 0)
  if (failed) {
    content = (
      <>
        <Notice
          tone="negative"
          action={
            <Button
              size="sm"
              busy={rebuilding}
              disabled={index === null}
              onClick={() => {
                if (index === null) return
                setRebuilding(true)
                index
                  .rebuild()
                  .catch(() => undefined)
                  .finally(() => {
                    setRebuilding(false)
                  })
              }}
            >
              {text.rebuild}
            </Button>
          }
        >
          {text.failed}
        </Notice>
        {howto}
      </>
    )
  } else if (
    listing.status === 'loading' ||
    (listing.value.status.phase !== 'ready' && listing.value.notes.length === 0)
  ) {
    const status = listing.status === 'ready' ? listing.value.status : null
    content = (
      <div className="notes-recent-loading" aria-busy="true">
        <p className="notes-recent-progress" role="status">
          {text.indexing(status?.indexed ?? 0, status?.total ?? 0)}
        </p>
        <ul className="notes-recent-list" aria-hidden="true">
          {[0, 1, 2, 3].map((row) => (
            <li key={row} className="notes-recent-row notes-recent-placeholder">
              <span />
              <span />
            </li>
          ))}
        </ul>
      </div>
    )
  } else if (found !== null || query.trim() !== '') {
    const hits = found?.hits ?? null
    content = (
      <section className="entry-section" aria-labelledby={`${ids}-found`}>
        <h2 id={`${ids}-found`} className="notes-recent-subtitle" aria-live="polite">
          {hits === null ? words.searching : words.results(hits.length, query.trim())}
        </h2>
        {hits === null || hits.length === 0 ? null : (
          <ul className="notes-recent-list entry-list">
            {hits.map((hit) => (
              <NoteRow
                key={hit.path}
                path={hit.path}
                title={hit.title}
                href={noteHref(hit.path)}
                marker={hit.marker}
                when={text.changed(changedWhen(titles.get(hit.path)?.mtime ?? now, now))}
                excerpt={<Marked value={hit.snippet} ranges={hit.highlights} />}
              />
            ))}
          </ul>
        )}
      </section>
    )
  } else if (contents !== null) {
    const { folder } = contents
    const shown = contents.notes.slice(0, FOLDER_NOTES)
    const color = folder.appearance?.color ?? null
    content = (
      <div
        className="entry-folder"
        data-rise
        style={(color === null ? {} : { '--card-hue': hueColor(color) }) as CSSProperties}
      >
        <nav className="entry-trail" aria-label={words.trail}>
          <Button
            variant="ghost"
            size="sm"
            icon={<ChevronLeft aria-hidden="true" />}
            onClick={close}
          >
            {words.back}
          </Button>
          {contents.trail.map((step) => (
            <span key={step.path} className="entry-trail-step">
              <span aria-hidden="true">/</span>
              <button
                type="button"
                className="entry-trail-link"
                onClick={() => {
                  setOpenFolder(step.path)
                }}
              >
                {step.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="entry-folder-head">
          <span className="entry-card-tile" aria-hidden="true">
            <CardIcon node={folder} />
          </span>
          <div>
            <h2 ref={folderHeading} tabIndex={-1} className="entry-folder-name">
              {folder.name}
            </h2>
            <p className="entry-folder-meta">
              {folder.notes === 0 ? words.emptyFolder : text.count(folder.notes)}
              {folder.latest > 0 ? `. ${words.lastChange(changedWhen(folder.latest, now))}.` : ''}
            </p>
          </div>
          <Button
            className="entry-folder-new"
            icon={<FilePlus2 aria-hidden="true" />}
            busy={creating}
            onClick={() => {
              onCreate(folder.path)
            }}
          >
            {notesStrings.newNote}
          </Button>
        </div>
        {contents.folders.length === 0 ? null : (
          <section className="entry-section" aria-labelledby={`${ids}-sub`}>
            <h3 id={`${ids}-sub`} className="notes-recent-subtitle">
              {words.subfolders}
            </h3>
            {cards(contents.folders, false)}
          </section>
        )}
        <section className="entry-section" aria-labelledby={`${ids}-in`}>
          <h3 id={`${ids}-in`} className="notes-recent-subtitle">
            {words.inFolder}
          </h3>
          {shown.length === 0 ? (
            <p className="entry-quiet">{words.noNotes}</p>
          ) : (
            <ul className="notes-recent-list entry-list">
              {shown.map((note) => (
                <NoteRow
                  key={note.path}
                  path={note.path}
                  title={titles.get(note.path)?.title ?? note.name}
                  href={noteHref(note.path)}
                  marker={note.marker}
                  when={text.changed(changedWhen(note.mtime, now))}
                  excerpt={excerptOf(note.path, note.mtime)}
                  folder={false}
                />
              ))}
            </ul>
          )}
          {contents.notes.length > shown.length ? (
            <p className="entry-quiet">{words.moreNotes(contents.notes.length - shown.length)}</p>
          ) : null}
        </section>
      </div>
    )
  } else if (listing.value.notes.length === 0 && shelves.length === 0) {
    content = (
      <>
        <EmptyState data-tour="notes-list">{text.empty}</EmptyState>
        {howto}
      </>
    )
  } else {
    content = (
      <>
        {shelves.length === 0 ? null : (
          <section className="entry-section" aria-labelledby={`${ids}-folders`}>
            <h2 id={`${ids}-folders`} className="notes-recent-subtitle">
              {words.folders}
            </h2>
            {shelves.map((shelf) => (
              <div key={shelf.section?.id ?? ''} className="entry-shelf">
                {shelf.section === null ? null : (
                  <h3 className="entry-shelf-name">
                    <span>{shelf.section.name}</span>
                  </h3>
                )}
                {cards(shelf.folders, entering)}
              </div>
            ))}
            <p className="entry-quiet entry-drop-hint">{words.dropHint}</p>
          </section>
        )}
        {marked.length === 0 ? null : (
          <section className="entry-section" aria-labelledby={`${ids}-marked`}>
            <h2 id={`${ids}-marked`} className="notes-recent-subtitle">
              {words.marked}
            </h2>
            <ul className="notes-recent-list entry-list">
              {marked.map((note) => (
                <NoteRow
                  key={note.path}
                  path={note.path}
                  title={note.title}
                  href={noteHref(note.path)}
                  marker={note.marker}
                  when={text.changed(changedWhen(note.mtime, now))}
                />
              ))}
            </ul>
          </section>
        )}
        <section className="entry-section" aria-labelledby={`${ids}-recent`}>
          <h2 id={`${ids}-recent`} className="notes-recent-subtitle">
            {text.title}
          </h2>
          <ul className="notes-recent-list entry-list" data-tour="notes-list">
            {recent.map((note) => (
              <NoteRow
                key={note.path}
                path={note.path}
                title={note.title}
                href={noteHref(note.path)}
                marker={note.marker}
                when={text.changed(changedWhen(note.mtime, now))}
                excerpt={excerptOf(note.path, note.mtime)}
              />
            ))}
          </ul>
        </section>
      </>
    )
  }

  const total = listing.status === 'ready' ? listing.value.notes.length : null
  const searchId = `${ids}-search`

  return (
    <section className="notes-recent notes-entry">
      <header className="notes-recent-head">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>
            {notesStrings.title}
          </h1>
          <p className="notes-recent-lead">
            {total === null || total === 0
              ? text.lead
              : `${text.count(total)} no vault. ${text.lead}`}
          </p>
        </div>
        <div className="notes-recent-actions">
          <Button
            variant="primary"
            icon={<FilePlus2 aria-hidden="true" />}
            busy={creating}
            data-tour="notes-new"
            onClick={() => {
              onCreate()
            }}
          >
            {notesStrings.newNote}
          </Button>
          <MoreMenu label={text.more} data-tour="notes-more">
            <MenuItem icon={<CalendarDays aria-hidden="true" />} onSelect={onDaily}>
              {notesStrings.dailyNote}
            </MenuItem>
          </MoreMenu>
        </div>
      </header>
      <div className="entry-search" role="search">
        <Search aria-hidden="true" />
        <label htmlFor={searchId} className="ui-visually-hidden">
          {words.search}
        </label>
        <input
          id={searchId}
          name="busca-notas"
          type="search"
          value={query}
          placeholder={words.searchHint}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query !== '') {
              event.preventDefault()
              setQuery('')
            }
          }}
        />
        {query === '' ? null : (
          <IconButton
            className="entry-search-clear"
            ground="sheet"
            label={words.clear}
            icon={<X />}
            onClick={() => {
              setQuery('')
            }}
          />
        )}
      </div>
      {content}
    </section>
  )
}
