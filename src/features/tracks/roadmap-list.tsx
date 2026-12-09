import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FolderInput,
  Map as MapIcon,
  Pencil,
  Trash2,
} from 'lucide-react'
import { useId, useMemo, type MouseEvent } from 'react'
import { Button, MenuItem, MenuSeparator, Meter, MoreMenu } from '@/ui'
import { useEntrance } from '@/ui/motion'
import type { IndexedTrack, RoadmapCategorySection } from '@/vault'
import { NONE_KEY } from './categories'
import { categoryStrings as text } from './category-strings'
import { MINI_MAP, miniMap, type RoadmapEntry, type RoadmapStep } from './list-organize'
import { roadmapStrings } from './roadmap-strings'
import type { TracksServices } from './screens'

// The roadmaps' list: where you stopped, then a card for each roadmap (a small picture of its
// map, its title, how much is done and the next block), grouped in sections by category when
// there are categories, each section closable.

const list = roadmapStrings.list

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** The share done, in whole percent: 100 only when every block counted is done. */
export function percentDone(track: IndexedTrack): number {
  const { done, total } = track.roadmap
  if (total <= 0) return 0
  return Math.min(100, Math.floor((done / total) * 100))
}

// ---- the small map -----------------------------------------------------------------------------

/**
 * A roadmap's map, small and on its side: the spine, each block a dot, done and being studied in
 * the map's own status tones, the next block ringed. A picture only (hidden from assistive
 * technology): the card says the same in words.
 */
export function MiniMap({ track, className }: { track: IndexedTrack; className: string }) {
  const map = useMemo(() => miniMap(track.nodes, track.roadmap.next), [track])
  return (
    <svg
      className={className}
      viewBox={`0 0 ${String(MINI_MAP.width)} ${String(MINI_MAP.height)}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      {map.spine === null ? null : (
        <line
          className="rml-mini-spine"
          x1={map.spine.x1}
          x2={map.spine.x2}
          y1={map.spine.y}
          y2={map.spine.y}
        />
      )}
      {map.links.map((link, at) => (
        <line key={at} className="rml-mini-link" {...link} />
      ))}
      {map.dots.map((dot) => (
        <g key={dot.key}>
          {dot.next ? (
            <circle className="rml-mini-next" cx={dot.x} cy={dot.y} r={dot.r + 2.6} />
          ) : null}
          <circle
            className="rml-mini-dot"
            data-status={dot.status ?? 'open'}
            data-main={dot.main || undefined}
            cx={dot.x}
            cy={dot.y}
            r={dot.r}
          />
        </g>
      ))}
    </svg>
  )
}

/** "Próximo bloco: Transações, dentro de Bancos de dados": the next block as one sentence. */
export function StepLine({ step, className }: { step: RoadmapStep; className: string }) {
  return (
    <p className={className}>
      {list.nextBlock}: <strong>{step.title}</strong>
      {step.main === undefined ? null : <>, {list.inMain(step.main)}</>}
    </p>
  )
}

// ---- where you stopped -------------------------------------------------------------------------

export function RoadmapResume({
  main,
  others,
  services,
}: {
  main: RoadmapEntry
  others: RoadmapEntry[]
  services: TracksServices
}) {
  const { track, step } = main
  const { done, total } = track.roadmap
  const titleId = useId()
  const open = (event: MouseEvent, path: string) => {
    event.preventDefault()
    services.openTrack(path, withModifier(event))
  }
  return (
    <section className="rml-resume" aria-label={list.resume} data-rise="">
      <div className="rml-resume-main">
        <p className="rml-resume-label">{list.resume}</p>
        <p className="rml-resume-title" id={titleId}>
          <a
            href={services.trackHref(track.path)}
            onClick={(event) => {
              open(event, track.path)
            }}
          >
            {track.title}
          </a>
        </p>
        {step === null ? null : <StepLine step={step} className="rml-resume-step" />}
        <MiniMap track={track} className="rml-resume-map" />
        <div className="rml-resume-foot">
          <div className="rml-resume-meter">
            <Meter
              label={roadmapStrings.progressLabel(track.title)}
              value={done}
              max={total}
              valueText={roadmapStrings.progress(done, total)}
            />
            <span className="rml-count">{roadmapStrings.progress(done, total)}</span>
          </div>
          <Button
            variant="primary"
            aria-describedby={titleId}
            onClick={(event) => {
              services.openTrack(track.path, withModifier(event))
            }}
          >
            {list.resumeAction}
          </Button>
        </div>
      </div>
      {others.length === 0 ? null : (
        <div className="rml-resume-others">
          <p className="rml-resume-label">{list.others}</p>
          <ul aria-label={list.othersLabel}>
            {others.map((other) => (
              <li key={other.track.path}>
                <a
                  href={services.trackHref(other.track.path)}
                  onClick={(event) => {
                    open(event, other.track.path)
                  }}
                >
                  {other.track.title}
                </a>
                <span className="rml-count">{text.percent(percentDone(other.track))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

// ---- cards -------------------------------------------------------------------------------------

interface CardProps {
  entry: RoadmapEntry
  description: string | undefined
  services: TracksServices
  onMove: (track: IndexedTrack) => void
}

/**
 * A roadmap: a small picture of its map, its title (the link, stretched over the card), its first
 * line of description, how much is done and its next block. The "⋯" sits above the link, never in
 * it.
 */
function RoadmapCard({ entry, description, services, onMove }: CardProps) {
  const { track, step } = entry
  const percent = percentDone(track)
  const { done, total } = track.roadmap
  return (
    <li className="rml-card ui-lift" data-state={entry.state}>
      <MiniMap track={track} className="rml-card-map" />
      <div className="rml-card-head">
        <a
          className="rml-card-link"
          href={services.trackHref(track.path)}
          onClick={(event) => {
            event.preventDefault()
            services.openTrack(track.path, withModifier(event))
          }}
        >
          {track.title}
          <span className="ui-visually-hidden">, {text.cardProgress(percent, done, total)}</span>
        </a>
        {track.issues.length > 0 ? (
          <CircleAlert className="rml-alert" role="img" aria-label={roadmapStrings.issues} />
        ) : null}
        <MoreMenu label={text.cardMore(track.title)} className="rml-card-more">
          <MenuItem
            icon={<MapIcon aria-hidden="true" />}
            onSelect={() => {
              services.openTrack(track.path, false)
            }}
          >
            {list.open}
          </MenuItem>
          <MenuItem
            icon={<FolderInput aria-hidden="true" />}
            onSelect={() => {
              onMove(track)
            }}
          >
            {text.moveTo}
          </MenuItem>
        </MoreMenu>
      </div>
      {description === undefined ? null : <p className="rml-card-desc">{description}</p>}
      <div className="rml-card-foot">
        <div className="rml-card-progress" aria-hidden="true">
          <span className="rml-card-bar">
            <span data-grow="x" style={{ transform: `scaleX(${String(percent / 100)})` }} />
          </span>
          <span className="rml-card-percent">{text.percent(percent)}</span>
        </div>
        <p className="rml-card-next" data-done={entry.state === 'done' || undefined}>
          {track.nodes.length === 0
            ? roadmapStrings.noBlocks
            : step === null
              ? roadmapStrings.allDone
              : roadmapStrings.next(step.title)}
        </p>
      </div>
    </li>
  )
}

interface CardsProps {
  entries: readonly RoadmapEntry[]
  descriptions: ReadonlyMap<string, string>
  services: TracksServices
  onMove: (track: IndexedTrack) => void
  label: string
  id?: string
  hidden?: boolean
}

/** A grid of cards: three a row on a wide screen, fewer as it narrows. */
export function RoadmapCards({
  entries,
  descriptions,
  services,
  onMove,
  label,
  id,
  hidden = false,
}: CardsProps) {
  // The cards deal in when the grid first shows (the list opening, or a section opened); a filter
  // or a search changes them at once.
  const entering = useEntrance(!hidden)
  return (
    <ul
      className="rml-cards"
      aria-label={label}
      {...(id === undefined ? {} : { id })}
      hidden={hidden}
      data-stagger={entering ? '' : undefined}
    >
      {entries.map((entry) => (
        <RoadmapCard
          key={entry.track.path}
          entry={entry}
          description={descriptions.get(entry.track.path)}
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
  entries: readonly RoadmapEntry[]
  /** Every roadmap of the section, whatever the tools show. */
  total: number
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
  entries,
  total,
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
            <span className="rml-quiet rml-section-count">
              {entries.length === total
                ? text.count(total)
                : `${String(entries.length)} de ${String(total)}`}
            </span>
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
      {entries.length === 0 ? (
        <p id={`${id}-cards`} className="rml-quiet rml-section-empty" hidden={!open}>
          {text.emptySection}
        </p>
      ) : (
        <RoadmapCards
          id={`${id}-cards`}
          hidden={!open}
          entries={entries}
          label={name}
          descriptions={descriptions}
          services={services}
          onMove={onMove}
        />
      )}
    </section>
  )
}
