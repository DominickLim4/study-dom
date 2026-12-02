import { ArrowLeft, CircleAlert, CircleCheck, Circle, FilePen, Plus } from 'lucide-react'
import { useId, useState, type MouseEvent, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { Button, Dialog, DialogContent, EmptyState, Meter, Notice, Spinner } from '@/ui'
import { createTrack, type IndexedTrack } from '@/vault'
import {
  itemTarget,
  progressOf,
  trackAt,
  trackRows,
  useTracksData,
  type ItemTarget,
  type TrackRow,
  type TracksData,
} from './data'
import { tracksStrings as text } from './strings'
import './tracks.css'

/** What the track screens need from the app. */
export interface TracksServices {
  trackHref: (path: VaultPath) => string
  openTrack: (path: VaultPath, beside: boolean) => void
  /** Opens the track's note in the editor. */
  editTrack: (path: VaultPath, beside: boolean) => void
  openItem: (target: ItemTarget, beside: boolean) => void
  /** Records a `studied` event for the note with this id (the app says how it went). */
  markStudied: (noteId: string, title: string) => Promise<void>
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

function DataState({ data, refresh }: { data: TracksData; refresh: () => void }) {
  if (data.status === 'error') {
    return (
      <div className="trk-state" role="alert">
        <p>{text.loadError}</p>
        <Button size="sm" onClick={refresh}>
          {text.retry}
        </Button>
      </div>
    )
  }
  return (
    <p className="trk-state" role="status">
      <Spinner size={14} label={null} />
      {data.status === 'building' ? text.building(data.indexed, data.total) : text.loading}
    </p>
  )
}

function Progress({ track }: { track: IndexedTrack }) {
  const { done, total } = progressOf(track)
  return (
    <div className="trk-progress">
      <Meter
        label={text.progressLabel(track.title)}
        value={done}
        max={total}
        valueText={text.progress(done, total)}
      />
      <span className="trk-count">{text.progress(done, total)}</span>
    </div>
  )
}

export interface TracksScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  services: TracksServices
  onNew: () => void
}

/** Trilhas: every track with its progress and the next item. */
export function TracksScreen({ headingRef, services, onNew }: TracksScreenProps) {
  const { data, refresh } = useTracksData()
  const tracks = data.status === 'ready' ? data.tracks : null
  return (
    <div className="trk">
      <header className="trk-head">
        <div className="trk-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            {text.title}
          </h1>
          {tracks === null || tracks.length === 0 ? null : (
            <p className="trk-quiet">{text.count(tracks.length)}</p>
          )}
        </div>
        <Button variant="primary" icon={<Plus />} onClick={onNew}>
          {text.newTrack}
        </Button>
      </header>
      {tracks === null ? (
        <DataState data={data} refresh={refresh} />
      ) : tracks.length === 0 ? (
        <EmptyState
          action={
            <Button icon={<Plus />} onClick={onNew}>
              {text.newTrack}
            </Button>
          }
        >
          {text.empty}
        </EmptyState>
      ) : (
        <ul className="trk-rows" aria-label={text.title}>
          {tracks.map((track) => (
            <li key={track.path} className="trk-row">
              <a
                className="trk-row-main"
                href={services.trackHref(track.path)}
                onClick={(event) => {
                  event.preventDefault()
                  services.openTrack(track.path, withModifier(event))
                }}
              >
                <span className="trk-row-title">
                  {track.title}
                  {track.issues.length > 0 ? (
                    <CircleAlert className="trk-alert" aria-label={text.issues} />
                  ) : null}
                </span>
                <span className="trk-quiet">
                  {track.next === null
                    ? track.total === 0
                      ? text.noItems
                      : text.allDone
                    : text.next(
                        track.items.find((entry) => entry.target === track.next?.target)?.title ??
                          track.next.target,
                      )}
                </span>
              </a>
              <Progress track={track} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export interface TrackScreenProps {
  path: VaultPath
  headingRef?: Ref<HTMLHeadingElement>
  tracksHref: string
  onBack: () => void
  services: TracksServices
}

/** A track: its items in order, each with its kind and situation, the next one marked. */
export function TrackScreen({ path, headingRef, tracksHref, onBack, services }: TrackScreenProps) {
  const { data } = useTracksData()
  const track = data.status === 'ready' ? trackAt(data.tracks, path) : null
  const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
  return (
    <div className="trk">
      <nav className="trk-back">
        <a
          href={tracksHref}
          onClick={(event) => {
            event.preventDefault()
            onBack()
          }}
        >
          <ArrowLeft aria-hidden="true" />
          {text.back}
        </a>
      </nav>
      {track === null ? (
        <>
          <h1 ref={headingRef} tabIndex={-1} className="trk-title">
            {name}
          </h1>
          {data.status === 'ready' ? (
            <Notice tone="warning">{text.notFound}</Notice>
          ) : (
            <p className="trk-state" role="status">
              <Spinner size={14} label={null} />
              {text.loading}
            </p>
          )}
        </>
      ) : (
        <TrackBody track={track} headingRef={headingRef} services={services} />
      )}
    </div>
  )
}

function TrackBody({
  track,
  headingRef,
  services,
}: {
  track: IndexedTrack
  headingRef?: Ref<HTMLHeadingElement> | undefined
  services: TracksServices
}) {
  const rows = trackRows(track)
  return (
    <>
      <header className="trk-track-head">
        <h1 ref={headingRef} tabIndex={-1} className="trk-title">
          {track.title}
        </h1>
        <div className="trk-track-meta">
          <Progress track={track} />
          <a
            className="trk-quiet-link"
            href={services.trackHref(track.path)}
            onClick={(event) => {
              event.preventDefault()
              services.editTrack(track.path, withModifier(event))
            }}
          >
            <FilePen aria-hidden="true" />
            {text.edit}
          </a>
        </div>
      </header>
      {track.issues.length > 0 ? (
        <Notice tone="warning" title={text.issues}>
          <ul className="trk-issues">
            {track.issues.map((issue, index) => (
              <li key={index}>
                {issue.field}: {issue.message}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {rows.length === 0 ? <p className="trk-quiet">{text.noItems}</p> : null}
      <ol className="trk-items">
        {rows.map((row) => (
          <ItemRow
            key={`${row.item.target}:${String(row.item.line)}`}
            row={row}
            services={services}
          />
        ))}
      </ol>
      {track.repeated.length > 0 ? (
        <div className="trk-repeated">
          <p className="trk-quiet">{text.repeated(track.repeated.length)}</p>
          <ul>
            {track.repeated.map((entry) => (
              <li key={`${entry.target}:${String(entry.line)}`} className="trk-quiet">
                [[{entry.target}]] · {text.line(entry.line)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  )
}

function ItemRow({ row, services }: { row: TrackRow; services: TracksServices }) {
  const { item } = row
  const target = itemTarget(item)
  const [busy, setBusy] = useState(false)
  const Mark = item.status === 'done' ? CircleCheck : Circle
  return (
    <li
      className="trk-item"
      data-status={item.status}
      data-next={row.isNext || undefined}
      data-kind={item.kind}
    >
      <Mark className="trk-item-mark" aria-label={text.status[item.status]} />
      <span className="trk-item-number" aria-hidden="true">
        {String(row.number).padStart(2, '0')}
      </span>
      <span className="trk-item-main">
        {target === null ? (
          <span className="trk-item-title">{item.alias ?? item.target}</span>
        ) : (
          <a
            className="trk-item-title"
            href="#"
            onClick={(event) => {
              event.preventDefault()
              services.openItem(target, withModifier(event))
            }}
          >
            {item.title}
          </a>
        )}
        <span className="trk-quiet">
          {text.kind[item.kind]}
          {row.isNext ? ` · ${text.nextMark}` : ''}
          {item.kind === 'unresolved' ? ` · ${text.unresolved(item.target)}` : ''}
          {item.issue === undefined || row.studied === 'no-id' || item.kind === 'unresolved'
            ? ''
            : ` · ${item.issue}`}
        </span>
      </span>
      {row.studied === 'ready' && item.id !== undefined ? (
        <Button
          size="sm"
          variant="ghost"
          busy={busy}
          onClick={() => {
            const id = item.id
            if (id === undefined) return
            setBusy(true)
            void services.markStudied(id, item.title).finally(() => {
              setBusy(false)
            })
          }}
        >
          {text.markStudied}
        </Button>
      ) : row.studied === 'done' ? (
        <span className="trk-quiet">{text.studied}</span>
      ) : row.studied === 'no-id' ? (
        <span className="trk-quiet" title={text.noIdHint}>
          {text.noId}
        </span>
      ) : (
        <span />
      )}
    </li>
  )
}

/** The bar shown with a track's note: its progress and a link to the track's screen. */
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
  const next =
    track.next === null
      ? null
      : (track.items.find((entry) => entry.target === track.next?.target)?.title ??
        track.next.target)
  return (
    <nav className="trk-bar" aria-label={text.title}>
      <Progress track={track} />
      <span className="trk-quiet">{next === null ? text.allDone : text.next(next)}</span>
      <a
        className="trk-quiet-link"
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

/** "Nova trilha": a name, and the track is created in tracks/ and opened. */
export function NewTrackDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (path: VaultPath) => void
}) {
  const id = useId()
  const vault = useOpenVault()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.newDialog.title} className="trk-dialog">
        <form
          className="trk-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (busy) return
            if (name.trim() === '') {
              setFailure(text.newDialog.nameMissing)
              return
            }
            setBusy(true)
            setFailure(null)
            createTrack(vault.fs, name).then(
              (created) => {
                setBusy(false)
                setName('')
                onOpenChange(false)
                onCreated(created.path)
              },
              () => {
                setBusy(false)
                setFailure(text.newDialog.failed)
              },
            )
          }}
        >
          <label htmlFor={`${id}-name`}>{text.newDialog.name}</label>
          <input
            id={`${id}-name`}
            className="trk-input"
            value={name}
            autoComplete="off"
            placeholder={text.newDialog.placeholder}
            onChange={(event) => {
              setName(event.target.value)
            }}
          />
          {failure === null ? null : <p className="trk-error">{failure}</p>}
          <footer className="trk-form-footer">
            <Button type="submit" variant="primary" busy={busy}>
              {text.newDialog.create}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}
