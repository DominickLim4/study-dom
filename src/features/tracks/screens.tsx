import { ClipboardPaste, FolderPlus, Plus } from 'lucide-react'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useListPrefs, useListSearch, useOpenVault } from '@/session'
import {
  Button,
  EmptyState,
  ListTools,
  MenuItem,
  Meter,
  MoreMenu,
  Spinner,
  withModifier,
} from '@/ui'
import {
  DEFAULT_LIST_PREFS,
  LIST_FILTERS,
  LIST_SORTS,
  groupByRoadmapCategory,
  isRoadmapCategoryError,
  organizeList,
  pickInProgress,
  readNote,
  readRoadmap,
  roadmapCategoryKey,
  type IndexedTrack,
  type ListPrefs,
  type RoadmapCategorySection,
  type RoadmapMark,
} from '@/vault'
import { NONE_KEY, useCategoryList, useCollapsedCategories } from './categories'
import { CategoryNameDialog, MoveToCategoryDialog, RemoveCategoryDialog } from './category-dialogs'
import { categoryStrings as categoryText } from './category-strings'
import { trackAt, useTracksData, type ItemTarget, type TracksData } from './data'
import {
  LIST_PREFS_KEY,
  recordRoadmapOpened,
  roadmapKey,
  searchKey,
  useOpenedRoadmaps,
} from './list-device'
import { roadmapEntry, type RoadmapEntry } from './list-organize'
import { RoadmapCards, RoadmapResume, RoadmapSection, type SectionActions } from './roadmap-list'
import { roadmapStrings as text } from './roadmap-strings'
import './roadmap-list.css'

/** What the roadmap screens need from the app. */
export interface TracksServices {
  trackHref: (path: VaultPath) => string
  openTrack: (path: VaultPath, beside: boolean) => void
  /** Opens the track's note in the editor. */
  editTrack: (path: VaultPath, beside: boolean) => void
  openItem: (target: ItemTarget, beside: boolean) => void
  /** Records a `studied` event for the note with this id (the app says how it went). */
  markStudied: (noteId: string, title: string) => Promise<void>
  /** Records a hand mark on the block `node` of the track whose id is `track` (null: none). */
  markNode: (
    track: string,
    node: string,
    status: RoadmapMark | null,
  ) => Promise<'written' | 'queued' | 'failed'>
  /** Says something in the app's status line. */
  announce: (message: string, tone: 'positive' | 'negative') => void
}

function DataState({ data, refresh }: { data: TracksData; refresh: () => void }) {
  if (data.status === 'error') {
    return (
      <div className="rml-state" role="alert">
        <p>{text.loadError}</p>
        <Button size="sm" onClick={refresh}>
          {text.retry}
        </Button>
      </div>
    )
  }
  return (
    <p className="rml-state" role="status">
      <Spinner size={14} label={null} />
      {data.status === 'building' ? text.building(data.indexed, data.total) : text.loading}
    </p>
  )
}

/** The title of a roadmap's next block, or what to say instead. */
function nextLine(track: IndexedTrack): string {
  if (track.nodes.length === 0) return text.noBlocks
  const next = track.roadmap.next
  if (next === null) return text.allDone
  return text.next(track.nodes.find((node) => node.key === next)?.title ?? next)
}

function Progress({ track }: { track: IndexedTrack }) {
  const { done, total } = track.roadmap
  return (
    <div className="rml-progress">
      <Meter
        label={text.progressLabel(track.title)}
        value={done}
        max={total}
        valueText={text.progress(done, total)}
      />
      <span className="rml-count">{text.progress(done, total)}</span>
    </div>
  )
}

/** The first line of each roadmap's description, read from its file (a short list of files). */
function useDescriptions(tracks: readonly IndexedTrack[] | null): ReadonlyMap<string, string> {
  const vault = useOpenVault()
  const [found, setFound] = useState<ReadonlyMap<string, string>>(new Map())
  const key =
    tracks === null ? '' : tracks.map((track) => `${track.path}:${String(track.mtime)}`).join('\n')
  useEffect(() => {
    if (tracks === null) return
    let alive = true
    const read = async () => {
      const next = new Map<string, string>()
      for (const track of tracks.slice(0, 60)) {
        try {
          const note = await readNote(vault.fs, track.path)
          const line = readRoadmap(note.body)
            .roadmap.description.split('\n')
            .map((part) => part.trim())
            .find((part) => part !== '')
          if (line !== undefined) next.set(track.path, line)
        } catch {
          // A file that cannot be read shows no description.
        }
      }
      if (alive) setFound(next)
    }
    void read()
    return () => {
      alive = false
    }
    // `key` says when the list changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, vault])
  return found
}

export interface TracksScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  services: TracksServices
  onNew: () => void
  /** "Importar roadmap…": a roadmap the person already has, pasted. */
  onImport: () => void
  /** Where the closed sections are remembered, on this device. */
  local: LocalStore
  /** "Nova categoria…" was asked for from elsewhere (the palette): open it once shown. */
  newCategoryPending?: boolean
  onNewCategoryShown?: () => void
}

type ListDialog =
  | { kind: 'new' }
  | { kind: 'rename'; section: RoadmapCategorySection<IndexedTrack> }
  | { kind: 'remove'; section: RoadmapCategorySection<IndexedTrack> }
  | { kind: 'move'; track: IndexedTrack }

/** The tools show from this many roadmaps on (fewer are seen at a glance). */
const TOOLS_FROM = 4

/**
 * Roadmaps: where you stopped (the roadmap touched last, its next block, "Continuar"), then a
 * card for each, with a small picture of its map; grouped by category (in the order the person
 * chose, empty ones included, then "Sem categoria") when there are categories; a search, a filter
 * by state and the order over them, remembered on this device.
 */
export function TracksScreen({
  headingRef,
  services,
  onNew,
  onImport,
  local,
  newCategoryPending = false,
  onNewCategoryShown,
}: TracksScreenProps) {
  const vault = useOpenVault()
  const { data, refresh } = useTracksData()
  const tracks = data.status === 'ready' ? data.tracks : null
  const descriptions = useDescriptions(tracks)
  const categories = useCategoryList()
  const { collapsed, toggle } = useCollapsedCategories(local, vault.info.vaultId)
  const [dialog, setDialog] = useState<ListDialog | null>(null)
  const listed = categories.state.status === 'ready' ? categories.state.names : null

  // "Nova categoria…" from the palette opens here once, then the request is let go.
  const [requested, setRequested] = useState(false)
  if (newCategoryPending !== requested) {
    setRequested(newCategoryPending)
    if (newCategoryPending) setDialog({ kind: 'new' })
  }
  useEffect(() => {
    if (newCategoryPending) onNewCategoryShown?.()
  }, [newCategoryPending, onNewCategoryShown])

  const opened = useOpenedRoadmaps(local, vault.info.vaultId)
  const [prefs, setPrefs] = useListPrefs(local, LIST_PREFS_KEY)
  const view: ListPrefs = prefs ?? DEFAULT_LIST_PREFS
  const [query, setQuery] = useListSearch(searchKey(vault.info.vaultId))
  const entries = useMemo(
    () =>
      tracks === null || opened === null
        ? null
        : tracks.map((track) => roadmapEntry(track, opened[roadmapKey(track.path)])),
    [opened, tracks],
  )
  const visible = useMemo(
    () => (entries === null ? null : organizeList(entries, { ...view, query })),
    [entries, query, view],
  )
  // The search or a filter leave roadmaps out; the order only moves them, so it narrows nothing
  // (empty sections stay, with their "⋯").
  const narrowing = query !== '' || view.filter !== 'all'
  const showTools = entries !== null && (entries.length >= TOOLS_FROM || narrowing)
  const resume = useMemo(() => (entries === null ? null : pickInProgress(entries)), [entries])

  // Every roadmap, grouped: the sections, their order and their totals; then what the tools show.
  const grouped = useMemo(
    () =>
      tracks === null || listed === null
        ? null
        : groupByRoadmapCategory(tracks, (track) => track.category, listed),
    [listed, tracks],
  )
  const shownBySection = useMemo(() => {
    const byKey = new Map<string, RoadmapEntry[]>()
    for (const entry of visible ?? []) {
      const key =
        entry.track.category === undefined ? NONE_KEY : roadmapCategoryKey(entry.track.category)
      const own = byKey.get(key)
      if (own === undefined) byKey.set(key, [entry])
      else own.push(entry)
    }
    return byKey
  }, [visible])
  const names = grouped?.sections.map((section) => section.name) ?? []
  const announce = (message: string, tone: 'positive' | 'negative') => {
    services.announce(message, tone)
  }
  // Stable, so the cards (memo) stay as they are while the search is typed.
  const onMove = useCallback((track: IndexedTrack) => {
    setDialog({ kind: 'move', track })
  }, [])
  const actions: SectionActions = {
    rename: (section) => {
      setDialog({ kind: 'rename', section })
    },
    remove: (section) => {
      setDialog({ kind: 'remove', section })
    },
    move: (section, by) => {
      const order = [...names]
      const at = order.indexOf(section.name)
      const to = at + by
      if (at === -1 || to < 0 || to >= order.length) return
      order.splice(at, 1)
      order.splice(to, 0, section.name)
      categories.change({ op: 'order', names: order }).catch((reason: unknown) => {
        announce(
          isRoadmapCategoryError(reason, 'unreadable')
            ? categoryText.unreadable
            : categoryText.failed,
          'negative',
        )
      })
    },
  }

  const ready = grouped !== null && collapsed !== null && tracks !== null && visible !== null
  let body: ReactNode
  if (tracks === null) body = <DataState data={data} refresh={refresh} />
  else if (!ready) body = null
  else if (tracks.length === 0) body = <EmptyState>{text.empty}</EmptyState>
  else if (visible.length === 0 && narrowing) {
    body = (
      <EmptyState
        action={
          <Button
            onClick={() => {
              setQuery('')
              setPrefs((current) => ({ ...current, filter: 'all' }))
            }}
          >
            {text.list.showAll}
          </Button>
        }
      >
        {text.list.noMatch(query, view.filter === 'all' ? null : text.list.filters[view.filter])}
      </EmptyState>
    )
  } else if (grouped.sections.length === 0) {
    body = (
      <RoadmapCards
        entries={visible}
        label={text.title}
        descriptions={descriptions}
        services={services}
        onMove={onMove}
      />
    )
  } else {
    const shared = { actions, descriptions, services, onMove, onToggle: toggle }
    // With the search or a filter narrowing the list, a section with nothing to show steps aside.
    const sections = grouped.sections
      .map((section, index) => ({ section, index }))
      .filter(({ section }) => !narrowing || (shownBySection.get(section.key)?.length ?? 0) > 0)
    const loose = shownBySection.get(NONE_KEY) ?? []
    body = (
      <div className="rml-sections">
        {sections.map(({ section, index }) => (
          <RoadmapSection
            key={section.key}
            section={section}
            entries={shownBySection.get(section.key) ?? []}
            total={section.items.length}
            open={!collapsed.has(section.key)}
            first={index === 0}
            last={index === grouped.sections.length - 1}
            {...shared}
          />
        ))}
        {loose.length === 0 ? null : (
          <RoadmapSection
            section={null}
            entries={loose}
            total={grouped.uncategorized.length}
            open={!collapsed.has(NONE_KEY)}
            first
            last
            {...shared}
          />
        )}
      </div>
    )
  }

  return (
    <div className="rml">
      <header className="rml-head">
        <div className="rml-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            {text.title}
          </h1>
          {tracks === null || tracks.length === 0 ? null : (
            <p className="rml-quiet">{text.count(tracks.length)}</p>
          )}
        </div>
        <div className="rml-actions">
          {/* "Continuar" is the screen's one main action while there is a roadmap to go on with. */}
          <Button
            variant={resume?.main == null ? 'primary' : 'secondary'}
            icon={<Plus />}
            data-tour="tracks-new"
            onClick={onNew}
          >
            {text.newRoadmap}
          </Button>
          <MoreMenu label={text.listMore} data-tour="tracks-more">
            <MenuItem
              icon={<FolderPlus aria-hidden="true" />}
              onSelect={() => {
                setDialog({ kind: 'new' })
              }}
            >
              {categoryText.newCategory}
            </MenuItem>
            <MenuItem icon={<ClipboardPaste aria-hidden="true" />} onSelect={onImport}>
              {text.importRoadmap}
            </MenuItem>
          </MoreMenu>
        </div>
      </header>
      {resume?.main == null ? null : (
        <RoadmapResume main={resume.main} others={resume.others} services={services} />
      )}
      {showTools ? (
        <ListTools
          label={text.list.tools}
          search={{
            label: text.list.search,
            placeholder: text.list.searchPlaceholder,
            value: query,
            onChange: setQuery,
          }}
          status={narrowing && visible !== null ? text.list.results(visible.length) : ''}
          filter={{
            label: text.list.filter,
            value: view.filter,
            options: LIST_FILTERS.map((value) => ({ value, label: text.list.filters[value] })),
            onChange: (filter) => {
              setPrefs((current) => ({ ...current, filter }))
            },
          }}
          sort={{
            label: text.list.sort,
            value: view.sort,
            options: LIST_SORTS.map((value) => ({ value, label: text.list.sorts[value] })),
            onChange: (sort) => {
              setPrefs((current) => ({ ...current, sort }))
            },
          }}
        />
      ) : null}
      <div className="rml-body" data-tour="tracks-list">
        {body}
      </div>
      {dialog?.kind === 'new' ? (
        <CategoryNameDialog
          names={names}
          announce={announce}
          onClose={() => {
            setDialog(null)
          }}
        />
      ) : dialog?.kind === 'rename' ? (
        <CategoryNameDialog
          names={names}
          renaming={{ name: dialog.section.name, tracks: dialog.section.items }}
          announce={announce}
          onClose={() => {
            setDialog(null)
          }}
        />
      ) : dialog?.kind === 'remove' ? (
        <RemoveCategoryDialog
          name={dialog.section.name}
          tracks={dialog.section.items}
          announce={announce}
          onClose={() => {
            setDialog(null)
          }}
        />
      ) : dialog?.kind === 'move' ? (
        <MoveToCategoryDialog
          track={dialog.track}
          names={names}
          announce={announce}
          onClose={() => {
            setDialog(null)
          }}
        />
      ) : null}
    </div>
  )
}

const LazyRoadmapScreen = lazy(() =>
  import('./roadmap-screen').then((module) => ({ default: module.RoadmapScreen })),
)

export interface TrackScreenProps {
  path: VaultPath
  headingRef?: Ref<HTMLHeadingElement>
  tracksHref: string
  onBack: () => void
  services: TracksServices
  /** Where Roadmaps remembers, on this device, the roadmaps opened (for "Continuar"). */
  local: LocalStore
}

/** A roadmap: its map, loaded with the screen. */
export function TrackScreen({
  path,
  headingRef,
  tracksHref,
  onBack,
  services,
  local,
}: TrackScreenProps) {
  const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
  const vaultId = useOpenVault().info.vaultId
  useEffect(() => {
    recordRoadmapOpened(local, vaultId, path)
  }, [local, path, vaultId])
  return (
    <Suspense
      fallback={
        <div className="rml rml-loading">
          <h1 ref={headingRef} tabIndex={-1}>
            {name}
          </h1>
          <p className="rml-state" role="status">
            <Spinner size={14} label={null} />
            {text.loading}
          </p>
        </div>
      }
    >
      <LazyRoadmapScreen
        path={path}
        headingRef={headingRef}
        tracksHref={tracksHref}
        onBack={onBack}
        services={services}
      />
    </Suspense>
  )
}

/** The bar shown with a roadmap's note: its progress and a link to the roadmap. */
export function TrackBar({
  path,
  placement,
  services,
}: {
  path: VaultPath
  placement: 'top' | 'end'
  services: TracksServices
}) {
  const { data } = useTracksData()
  if (placement !== 'top' || data.status !== 'ready') return null
  const track = trackAt(data.tracks, path)
  if (track === null) return null
  return (
    <nav className="rml-bar" aria-label={text.title}>
      <Progress track={track} />
      <span className="rml-quiet">{nextLine(track)}</span>
      <a
        className="rml-link"
        href={services.trackHref(track.path)}
        onClick={(event) => {
          event.preventDefault()
          services.openTrack(track.path, withModifier(event))
        }}
      >
        {text.open}
      </a>
    </nav>
  )
}
