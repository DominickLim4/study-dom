import { CircleAlert, ClipboardPaste, Plus } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type MouseEvent, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { Button, EmptyState, MenuItem, Meter, MoreMenu, Spinner } from '@/ui'
import { useEntrance } from '@/ui/motion'
import { readNote, readRoadmap, type IndexedTrack, type RoadmapMark } from '@/vault'
import { trackAt, useTracksData, type ItemTarget, type TracksData } from './data'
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

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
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
}

/** Roadmaps: a card for each, with its progress and the next block. */
export function TracksScreen({ headingRef, services, onNew, onImport }: TracksScreenProps) {
  const { data, refresh } = useTracksData()
  const tracks = data.status === 'ready' ? data.tracks : null
  const descriptions = useDescriptions(tracks)
  const entering = useEntrance(tracks !== null)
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
          <Button variant="primary" icon={<Plus />} onClick={onNew}>
            {text.newRoadmap}
          </Button>
          <MoreMenu label={text.listMore}>
            <MenuItem icon={<ClipboardPaste aria-hidden="true" />} onSelect={onImport}>
              {text.importRoadmap}
            </MenuItem>
          </MoreMenu>
        </div>
      </header>
      {tracks === null ? (
        <DataState data={data} refresh={refresh} />
      ) : tracks.length === 0 ? (
        <EmptyState>{text.empty}</EmptyState>
      ) : (
        <ul className="rml-cards" aria-label={text.title} data-stagger={entering ? '' : undefined}>
          {tracks.map((track) => (
            <li key={track.path} className="rml-card ui-lift">
              <a
                className="rml-card-main"
                href={services.trackHref(track.path)}
                onClick={(event) => {
                  event.preventDefault()
                  services.openTrack(track.path, withModifier(event))
                }}
              >
                <span className="rml-card-title">
                  {track.title}
                  {track.issues.length > 0 ? (
                    <CircleAlert className="rml-alert" aria-label={text.issues} />
                  ) : null}
                </span>
                <span className="rml-card-description">{descriptions.get(track.path) ?? ''}</span>
                <span className="rml-quiet rml-card-next">{nextLine(track)}</span>
              </a>
              <div className="rml-card-foot">
                <Progress track={track} />
                <span className="rml-quiet">{text.blocks(track.nodes.length)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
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
}

/** A roadmap: its map, loaded with the screen. */
export function TrackScreen({ path, headingRef, tracksHref, onBack, services }: TrackScreenProps) {
  const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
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
