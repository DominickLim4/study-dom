import { Command as Cmdk } from 'cmdk'
import {
  BookMarked,
  BookOpenText,
  Braces,
  FilePlus2,
  FileText,
  GalleryVerticalEnd,
  GraduationCap,
  Route as RouteIcon,
  type LucideIcon,
} from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { VaultPath } from '@/platform/types'
import { Dialog, DialogContent, Kbd } from '@/ui'
import type { CatalogEntry, SearchHit, TextRange } from '@/vault'
import { MarkerSign } from '@/features/notes/files'
import { strings } from '@/app/strings'
import type { FindableKind } from './findables'
import {
  createSearchRunner,
  highlightPieces,
  paletteSections,
  parseQuery,
  staleRecent,
  type NoteRef,
  type PaletteItem,
  type SearchRunner,
} from './palette-results'
import { isAvailable, useCommands } from './registry'
import { formatShortcut } from './shortcuts'
import './palette.css'

const SEARCH_DELAY_MS = 120
const NAVIGATION_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'])

/** Where the palette finds notes and the rest of the vault; absent when no vault is open. */
export interface PaletteVault {
  /** Every note, read when the palette opens. */
  list: () => Promise<NoteRef[]>
  /** The index's catalog (problems, courses, lessons, packs, roadmaps), read when it opens. */
  catalog: () => Promise<CatalogEntry[]>
  search: (query: string) => Promise<SearchHit[]>
  /** The recent keys of what was opened last, newest first (see findables). */
  recent: readonly string[]
  /** Leaves out of the recent list what no longer exists. */
  forgetRecent: (keys: readonly string[]) => void
  /** Shows a note; `background` only adds its tab. */
  open: (path: VaultPath, background: boolean) => void
  /** Shows a note in a pane beside the focused one. */
  openBeside?: (path: VaultPath) => void
  /** Shows a catalog entry on its screen, here or in a pane beside. */
  openFound: (entry: CatalogEntry, beside: boolean) => void
  create: (title: string) => void
}

/** The icon of each kind of thing found; the label is strings.palette.kinds. */
const KIND_ICONS: Readonly<Record<FindableKind, LucideIcon>> = {
  note: FileText,
  problem: Braces,
  course: GraduationCap,
  lesson: BookOpenText,
  deck: GalleryVerticalEnd,
  roadmap: RouteIcon,
  reading: BookMarked,
}

export interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  apple: boolean
  /**
   * The control that opened the palette, if any. Safari does not focus a button on click, so the
   * element to return to cannot always be read from the focus.
   */
  openerRef?: RefObject<HTMLElement | null>
  vault?: PaletteVault | null
  /** Commands left out of the list: those of the areas hidden from the navigation. */
  hiddenCommands?: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

function Highlighted({ text, ranges }: { text: string; ranges: readonly TextRange[] }) {
  return (
    <>
      {highlightPieces(text, ranges).map((piece, at) =>
        piece.marked ? <mark key={at}>{piece.text}</mark> : piece.text,
      )}
    </>
  )
}

function folderOf(path: VaultPath): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? strings.palette.root : path.slice(0, slash)
}

/**
 * Notes, the rest of the vault and commands in one list. Opening shows what was opened last and
 * every command; typing matches names first (notes, problems, courses, lessons, packs, roadmaps,
 * each row with its kind), then commands, then the text of notes (searched after a pause, never
 * blocking typing); '>' keeps only commands. Enter opens or runs; Mod+Enter opens a note in a tab
 * without leaving the one on screen; Shift+Enter opens a note or anything else in a pane beside;
 * Escape closes.
 */
export function CommandPalette({
  open,
  onOpenChange,
  apple,
  openerRef,
  vault = null,
  hiddenCommands = NONE,
}: CommandPaletteProps) {
  const chosen = useRef<(() => void) | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  // Each opening gets fresh contents, even when it reopens while the last one is still fading out.
  const [openings, setOpenings] = useState({ open, count: 0 })
  if (openings.open !== open) setOpenings({ open, count: openings.count + (open ? 1 : 0) })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={strings.palette.title}
        hideTitle
        variant="palette"
        onOpenAutoFocus={() => {
          const focused = document.activeElement
          returnFocus.current =
            openerRef?.current ??
            (focused instanceof HTMLElement && focused !== document.body ? focused : null)
          if (openerRef !== undefined) openerRef.current = null
        }}
        onCloseAutoFocus={(event) => {
          const run = chosen.current
          const target = returnFocus.current
          chosen.current = null
          returnFocus.current = null
          // The palette opens from a shortcut as often as from its button, so it has no single
          // trigger to return to: focus goes back to wherever it was when the palette opened.
          event.preventDefault()
          if (target?.isConnected === true) target.focus({ preventScroll: true })
          // Run once the palette is gone, so the command acts on the screen, not on the dialog.
          run?.()
        }}
      >
        <PaletteBody
          opening={openings.count}
          apple={apple}
          notes={vault}
          hiddenCommands={hiddenCommands}
          onChoose={(run) => {
            chosen.current = run
            onOpenChange(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

/** The palette's contents: every opening starts empty. */
function PaletteBody({
  opening,
  apple,
  notes,
  hiddenCommands,
  onChoose,
}: {
  /** Counts openings; a new one empties the palette (it may reopen before it finished closing). */
  opening: number
  apple: boolean
  notes: PaletteVault | null
  hiddenCommands: ReadonlySet<string>
  onChoose: (run: () => void) => void
}) {
  const commands = useCommands().filter(
    (command) => command.hidden !== true && !hiddenCommands.has(command.id),
  )
  const [query, setQuery] = useState('')
  const [noteList, setNoteList] = useState<NoteRef[]>([])
  const [catalog, setCatalog] = useState<CatalogEntry[]>([])
  const [hits, setHits] = useState<{ query: string; hits: SearchHit[] } | null>(null)
  /** The row the person moved to (arrows, pointer) for this query; otherwise the first row. */
  const [choice, setChoice] = useState<{ query: string; id: string } | null>(null)
  const moved = useRef(false)
  // cmdk keeps its own copy of the selected row and may move it when rows mount or leave; the
  // palette's choice is the truth, and toggling a trailing space (cmdk trims the value) makes
  // cmdk take it again.
  const [resync, setResync] = useState(false)
  /** Where the pointer was last seen: a move to the same place is the page shifting under it. */
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const runner = useRef<SearchRunner | null>(null)
  const [seen, setSeen] = useState(opening)
  if (seen !== opening) {
    setSeen(opening)
    setQuery('')
    setHits(null)
    setChoice(null)
  }

  useEffect(() => {
    if (notes === null) return
    let alive = true
    const listed = notes.list()
    const catalogued = notes.catalog()
    listed.then(
      (list) => {
        if (alive) setNoteList(list)
      },
      () => undefined,
    )
    catalogued.then(
      (entries) => {
        if (alive) setCatalog(entries)
      },
      () => undefined,
    )
    // The catalog answers once every note is read: then what is gone leaves the recent list.
    Promise.all([listed, catalogued]).then(
      ([list, entries]) => {
        if (alive && list.length > 0) notes.forgetRecent(staleRecent(notes.recent, list, entries))
      },
      () => undefined,
    )
    const created = createSearchRunner({
      search: (text) => notes.search(text),
      delayMs: SEARCH_DELAY_MS,
      onResult: (asked, found) => {
        if (alive) setHits(found === null ? null : { query: asked, hits: found })
      },
    })
    runner.current = created
    return () => {
      alive = false
      created.dispose()
      if (runner.current === created) runner.current = null
    }
  }, [notes])

  const available = commands.filter(isAvailable)
  const parsed = parseQuery(query)
  const searchable = notes !== null && !parsed.commandsOnly && parsed.text !== ''
  const currentHits = hits?.query === query ? hits.hits : null
  // Cheap enough per keystroke: title matching is well under a millisecond per thousand notes.
  const sections = paletteSections({
    query,
    notes: notes === null ? [] : noteList,
    catalog: notes === null ? [] : catalog,
    recent: notes?.recent ?? [],
    commands: available,
    hits: searchable ? currentHits : [],
    headings: strings.palette.headings,
  })
  const byId = new Map(sections.flatMap((section) => section.items.map((item) => [item.id, item])))
  const searching = searchable && currentHits === null
  const noMatches =
    searchable &&
    !searching &&
    !sections.some((section) => section.id === 'titles' || section.id === 'hits')
  // Results that arrive later (text hits) never pull the selection away from the top row, and a
  // row the person chose stays chosen while it is listed.
  const firstId = sections[0]?.items[0]?.id ?? ''
  const selected = choice?.query === query && byId.has(choice.id) ? choice.id : firstId

  const choose = (item: PaletteItem, background: boolean) => {
    switch (item.kind) {
      case 'command':
        onChoose(() => {
          void item.command.run()
        })
        break
      case 'note':
        onChoose(() => {
          notes?.open(item.path, background)
        })
        break
      case 'hit': {
        const { entry } = item
        onChoose(() => {
          if (entry === undefined) notes?.open(item.path, background)
          else notes?.openFound(entry, false)
        })
        break
      }
      case 'entry':
        onChoose(() => {
          notes?.openFound(item.entry, false)
        })
        break
      case 'create':
        onChoose(() => {
          notes?.create(item.title)
        })
        break
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (NAVIGATION_KEYS.has(event.key)) moved.current = true
    const mod = apple ? event.metaKey : event.ctrlKey
    if (event.key !== 'Enter' || event.altKey) return
    const beside = event.shiftKey && !mod && notes?.openBeside !== undefined
    if (!mod && !beside) return
    const selected = event.currentTarget.querySelector<HTMLElement>(
      '[cmdk-item][data-selected="true"]',
    )
    const item = byId.get(selected?.dataset['value'] ?? '')
    if (item === undefined) return
    const entry = item.kind === 'entry' ? item.entry : item.kind === 'hit' ? item.entry : undefined
    if (entry !== undefined) {
      // Not a note: Shift+Enter shows it beside; Mod+Enter opens it as Enter does.
      event.preventDefault()
      onChoose(() => {
        notes?.openFound(entry, beside)
      })
      return
    }
    if (item.kind !== 'note' && item.kind !== 'hit') return
    event.preventDefault()
    const openBeside = notes?.openBeside
    if (beside && openBeside !== undefined) {
      const path = item.path
      onChoose(() => {
        openBeside(path)
      })
    } else choose(item, true)
  }

  return (
    <Cmdk
      className="app-palette"
      label={strings.palette.title}
      loop
      // Ctrl+K and Ctrl+J would move the selection; Ctrl+K must reach the palette's own toggle.
      vimBindings={false}
      shouldFilter={false}
      value={resync ? `${selected} ` : selected}
      onValueChange={(id) => {
        if (moved.current) setChoice({ query, id })
        else if (id !== selected) setResync((flag) => !flag)
      }}
      onKeyDown={onKeyDown}
      // Browsers report a move when the rows shift under a still pointer (results arriving), so
      // the palette, not cmdk, picks the row under the pointer, and only when it really moved.
      disablePointerSelection
      onPointerMoveCapture={(event) => {
        const last = pointer.current
        pointer.current = { x: event.clientX, y: event.clientY }
        if (last === null || (last.x === event.clientX && last.y === event.clientY)) return
        const row =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[cmdk-item]:not([aria-disabled="true"])')
            : null
        const id = row?.dataset['value']
        if (id === undefined || !byId.has(id)) return
        moved.current = true
        setChoice({ query, id })
      }}
    >
      <Cmdk.Input
        className="app-palette-input"
        placeholder={strings.palette.placeholder}
        value={query}
        onValueChange={(next) => {
          moved.current = false
          setQuery(next)
          runner.current?.query(next)
        }}
      />
      <Cmdk.List className="app-palette-list">
        <Cmdk.Empty className="app-palette-empty">
          {searching
            ? strings.palette.searching
            : notes === null
              ? strings.palette.empty
              : strings.palette.emptyNotes}
        </Cmdk.Empty>
        {sections.map((section) => (
          <Fragment key={section.id}>
            {section.id === 'create' && noMatches ? (
              <p className="app-palette-pending">{strings.palette.noMatches}</p>
            ) : null}
            <Cmdk.Group heading={section.heading} className="app-palette-group">
              {section.items.map((item) => (
                <Cmdk.Item
                  key={item.id}
                  value={item.id}
                  className="app-palette-item"
                  data-kind={item.kind}
                  aria-label={spokenName(item)}
                  onSelect={() => {
                    choose(item, false)
                  }}
                >
                  <PaletteRow item={item} apple={apple} />
                </Cmdk.Item>
              ))}
            </Cmdk.Group>
          </Fragment>
        ))}
        {searching && sections.length > 0 ? (
          <p className="app-palette-pending" role="status">
            {strings.palette.searching}
          </p>
        ) : null}
      </Cmdk.List>
      {notes === null ? null : (
        <p className="app-palette-foot" aria-hidden="true">
          {strings.palette.backgroundHint(formatShortcut('Mod+Enter', apple))}
          {notes.openBeside === undefined
            ? null
            : ` · ${strings.palette.besideHint(formatShortcut('Shift+Enter', apple))}`}
        </p>
      )}
    </Cmdk>
  )
}

/**
 * What a screen reader says for a row found by name or text: the name, its kind and where it is
 * (the row's spans would otherwise run together). Commands and "Criar nota" say their text.
 */
function spokenName(item: PaletteItem): string | undefined {
  const kinds = strings.palette.kinds
  const parts = (...pieces: (string | undefined)[]) =>
    pieces.filter((piece) => piece !== undefined && piece !== '').join(', ')
  switch (item.kind) {
    case 'note':
      return parts(item.title, kinds.note, folderOf(item.path))
    case 'entry':
      return parts(
        item.entry.title,
        kinds[item.entry.kind],
        'context' in item.entry ? item.entry.context : undefined,
      )
    case 'hit':
      return parts(
        item.title,
        kinds[item.entry?.kind ?? 'note'],
        item.entry === undefined ? folderOf(item.path) : undefined,
        item.snippet,
      )
    case 'command':
    case 'create':
      return undefined
  }
}

function KindLabel({ kind }: { kind: FindableKind }) {
  return <span className="app-palette-kind">{strings.palette.kinds[kind]}</span>
}

function KindIcon({ kind }: { kind: FindableKind }) {
  const Icon = KIND_ICONS[kind]
  return <Icon className="app-palette-icon" aria-hidden="true" />
}

function PaletteRow({ item, apple }: { item: PaletteItem; apple: boolean }) {
  switch (item.kind) {
    case 'command':
      return (
        <>
          <span className="app-palette-title">{item.command.title}</span>
          {item.command.shortcut === undefined ? null : (
            <Kbd>{formatShortcut(item.command.shortcut, apple)}</Kbd>
          )}
        </>
      )
    case 'note':
      return (
        <>
          <KindIcon kind="note" />
          <span className="app-palette-title">
            <Highlighted text={item.title} ranges={item.highlights} />
          </span>
          <span className="app-palette-meta">{folderOf(item.path)}</span>
          <KindLabel kind="note" />
        </>
      )
    case 'entry': {
      const { entry } = item
      const context: string | undefined = 'context' in entry ? entry.context : undefined
      return (
        <>
          <KindIcon kind={entry.kind} />
          <span className="app-palette-title">
            <Highlighted text={entry.title} ranges={item.highlights} />
          </span>
          {context === undefined ? null : <span className="app-palette-meta">{context}</span>}
          <KindLabel kind={entry.kind} />
        </>
      )
    }
    case 'hit':
      return (
        <>
          <KindIcon kind={item.entry?.kind ?? 'note'} />
          <span className="app-palette-stack">
            <span className="app-palette-title">
              <Highlighted text={item.title} ranges={item.titleHighlights} />
              {item.marker === undefined ? null : (
                <>
                  {' '}
                  <MarkerSign marker={item.marker} />
                </>
              )}
              {item.entry === undefined ? (
                <span className="app-palette-meta"> · {folderOf(item.path)}</span>
              ) : null}
            </span>
            <span className="app-palette-snippet">
              <Highlighted text={item.snippet} ranges={item.highlights} />
            </span>
          </span>
          <KindLabel kind={item.entry?.kind ?? 'note'} />
        </>
      )
    case 'create':
      return (
        <>
          <FilePlus2 className="app-palette-icon" aria-hidden="true" />
          <span className="app-palette-title">{strings.palette.create(item.title)}</span>
        </>
      )
  }
}
