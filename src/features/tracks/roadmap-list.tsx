import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FolderInput,
  Pencil,
  Trash2,
} from 'lucide-react'
import { useId, type MouseEvent } from 'react'
import { MenuItem, MenuSeparator, MoreMenu } from '@/ui'
import { useEntrance } from '@/ui/motion'
import type { IndexedTrack, RoadmapCategorySection } from '@/vault'
import { NONE_KEY } from './categories'
import { categoryStrings as text } from './category-strings'
import { roadmapStrings } from './roadmap-strings'
import type { TracksServices } from './screens'

// The roadmaps' list: compact cards (the title and how much is done, the card filling with it),
// grouped in sections by category when there are categories, each section closable.

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** The share done, in whole percent: 100 only when every block counted is done. */
export function percentDone(track: IndexedTrack): number {
  const { done, total } = track.roadmap
  if (total <= 0) return 0
  return Math.min(100, Math.floor((done / total) * 100))
}

interface CardProps {
  track: IndexedTrack
  description: string | undefined
  services: TracksServices
  onMove: (track: IndexedTrack) => void
}

/** A roadmap: its title and percent, the card itself filled from the left as far as is done. */
function RoadmapCard({ track, description, services, onMove }: CardProps) {
  const percent = percentDone(track)
  const ratio = percent / 100
  const { done, total } = track.roadmap
  return (
    <li className="rml-card ui-lift" data-complete={percent === 100 || undefined}>
      <span className="rml-card-track" aria-hidden="true">
        <span
          className="rml-card-fill"
          data-grow="x"
          style={{ transform: `scaleX(${String(ratio)})` }}
        />
      </span>
      <a
        className="rml-card-main"
        href={services.trackHref(track.path)}
        {...(description === undefined ? {} : { title: description })}
        onClick={(event) => {
          event.preventDefault()
          services.openTrack(track.path, withModifier(event))
        }}
      >
        <span className="rml-card-title">{track.title}</span>
        {track.issues.length > 0 ? (
          <CircleAlert className="rml-alert" role="img" aria-label={roadmapStrings.issues} />
        ) : null}
        <span className="rml-card-percent" aria-hidden="true">
          {text.percent(percent)}
        </span>
        <span className="ui-visually-hidden">, {text.cardProgress(percent, done, total)}</span>
      </a>
      <MoreMenu label={text.cardMore(track.title)} className="rml-card-more">
        <MenuItem
          icon={<FolderInput aria-hidden="true" />}
          onSelect={() => {
            onMove(track)
          }}
        >
          {text.moveTo}
        </MenuItem>
      </MoreMenu>
    </li>
  )
}

interface CardsProps {
  tracks: readonly IndexedTrack[]
  descriptions: ReadonlyMap<string, string>
  services: TracksServices
  onMove: (track: IndexedTrack) => void
  label: string
  id?: string
  hidden?: boolean
}

/** A grid of cards: three a row on a wide screen, fewer as it narrows. */
export function RoadmapCards({
  tracks,
  descriptions,
  services,
  onMove,
  label,
  id,
  hidden = false,
}: CardsProps) {
  // The cards deal in when the grid first shows (the list opening, or a section opened).
  const entering = useEntrance(!hidden)
  return (
    <ul
      className="rml-cards"
      aria-label={label}
      {...(id === undefined ? {} : { id })}
      hidden={hidden}
      data-stagger={entering ? '' : undefined}
    >
      {tracks.map((track) => (
        <RoadmapCard
          key={track.path}
          track={track}
          description={descriptions.get(track.path)}
          services={services}
          onMove={onMove}
        />
      ))}
    </ul>
  )
}

export interface SectionActions {
  rename: (section: RoadmapCategorySection<IndexedTrack>) => void
  remove: (section: RoadmapCategorySection<IndexedTrack>) => void
  move: (section: RoadmapCategorySection<IndexedTrack>, by: -1 | 1) => void
}

interface SectionProps {
  /** null: "Sem categoria". */
  section: RoadmapCategorySection<IndexedTrack> | null
  tracks: readonly IndexedTrack[]
  open: boolean
  onToggle: (key: string) => void
  /** Where it is among the categories, for "Mover para cima/baixo". */
  first: boolean
  last: boolean
  actions: SectionActions
  descriptions: ReadonlyMap<string, string>
  services: TracksServices
  onMove: (track: IndexedTrack) => void
}

/** A category's heading (a button that opens and closes it, with its "⋯") and its cards. */
export function RoadmapSection({
  section,
  tracks,
  open,
  onToggle,
  first,
  last,
  actions,
  descriptions,
  services,
  onMove,
}: SectionProps) {
  const id = useId()
  const name = section?.name ?? text.none
  const key = section?.key ?? NONE_KEY
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <section className="rml-section" aria-labelledby={`${id}-name`}>
      <div className="rml-section-head">
        <h2 className="rml-section-title">
          <button
            type="button"
            className="rml-section-toggle"
            aria-expanded={open}
            aria-controls={`${id}-cards`}
            onClick={() => {
              onToggle(key)
            }}
          >
            <Chevron className="rml-section-chevron" aria-hidden="true" />
            <span id={`${id}-name`}>{name}</span>
            <span className="rml-quiet rml-section-count">{text.count(tracks.length)}</span>
          </button>
        </h2>
        {section === null ? null : (
          <MoreMenu label={text.sectionMore(name)}>
            <MenuItem
              icon={<Pencil aria-hidden="true" />}
              onSelect={() => {
                actions.rename(section)
              }}
            >
              {text.rename}
            </MenuItem>
            <MenuItem
              icon={<ArrowUp aria-hidden="true" />}
              disabled={first}
              onSelect={() => {
                actions.move(section, -1)
              }}
            >
              {text.moveUp}
            </MenuItem>
            <MenuItem
              icon={<ArrowDown aria-hidden="true" />}
              disabled={last}
              onSelect={() => {
                actions.move(section, 1)
              }}
            >
              {text.moveDown}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={<Trash2 aria-hidden="true" />}
              tone="danger"
              onSelect={() => {
                actions.remove(section)
              }}
            >
              {text.remove}
            </MenuItem>
          </MoreMenu>
        )}
      </div>
      {tracks.length === 0 ? (
        <p id={`${id}-cards`} className="rml-quiet rml-section-empty" hidden={!open}>
          {text.emptySection}
        </p>
      ) : (
        <RoadmapCards
          id={`${id}-cards`}
          hidden={!open}
          tracks={tracks}
          label={name}
          descriptions={descriptions}
          services={services}
          onMove={onMove}
        />
      )}
    </section>
  )
}
