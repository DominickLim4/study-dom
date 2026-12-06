import { BookOpen, ExternalLink, FileText, GraduationCap, Plus, Video } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  type CSSProperties,
  type MouseEvent,
  type Ref,
} from 'react'
import type { VaultPath } from '@/platform/types'
import {
  Button,
  EmptyState,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MoreMenu,
  Spinner,
} from '@/ui'
import { useEntrance } from '@/ui/motion'
import {
  READING_STATUSES,
  pathKey,
  readingHost,
  type IndexedReading,
  type ReadingInput,
  type ReadingKind,
  type ReadingStatus,
} from '@/vault'
import { NewReadingDialog } from './NewReadingDialog'
import { nextStatus, readingShelves, type ReadingShelf } from './shelf'
import { addedText, readingStrings as text } from './strings'
import './readings.css'

export type ReadingsData =
  | { status: 'loading' }
  | { status: 'building'; indexed: number; total: number }
  | { status: 'error' }
  | { status: 'ready'; readings: IndexedReading[] }

export interface ReadingsScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  data: ReadingsData
  onRetry: () => void
  noteHref: (path: VaultPath) => string
  onOpenNote: (path: VaultPath) => void
  /** Moves a reading to another state; the screen shows the new state at once. */
  onSetStatus: (reading: IndexedReading, status: ReadingStatus) => void
  /** "Nova leitura" is open (by its button or by the palette). */
  creating: boolean
  onCreatingChange: (open: boolean) => void
  /** Creates the reading; rejects when it could not be written. */
  onCreate: (input: ReadingInput) => Promise<void>
  /**
   * The reading the screen was opened at (the palette's way to one reading): its row is marked,
   * brought into view and its title takes the keyboard, once, when the queue shows it.
   */
  highlight?: VaultPath
}

const KIND_ICON: Record<ReadingKind, typeof FileText> = {
  artigo: FileText,
  video: Video,
  livro: BookOpen,
  curso: GraduationCap,
}

function withModifier(event: MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
}

/**
 * Leituras: the reading queue, one shelf per state (Lendo, Quero ler, Lidos). Each reading opens
 * its note (the person's annotation); its link opens in another tab, by the person's own click.
 */
export function ReadingsScreen(props: ReadingsScreenProps) {
  const { headingRef, data, creating, onCreatingChange, onCreate } = props
  const readings = data.status === 'ready' ? data.readings : null
  const shelves = useMemo(() => (readings === null ? [] : readingShelves(readings)), [readings])
  const entering = useEntrance(readings !== null)
  const highlighted = useMemo(() => {
    if (props.highlight === undefined || readings === null) return null
    const key = pathKey(props.highlight)
    return readings.find((reading) => pathKey(reading.path) === key)?.path ?? null
  }, [props.highlight, readings])

  // Once per reading asked for: moving it to another shelf later does not pull the page back to it.
  const root = useRef<HTMLDivElement>(null)
  const shown = useRef<VaultPath | null>(null)
  useEffect(() => {
    if (highlighted === null || shown.current === highlighted) return
    shown.current = highlighted
    const row = root.current?.querySelector<HTMLElement>('.rd-row[data-highlight]')
    row?.querySelector<HTMLElement>('.rd-title')?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'center' })
  }, [highlighted])

  return (
    <div className="rd" ref={root}>
      <header className="rd-head">
        <div className="rd-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            {text.title}
          </h1>
          {readings === null ? null : <p className="rd-count">{text.count(readings.length)}</p>}
        </div>
        <Button
          variant="primary"
          icon={<Plus aria-hidden="true" />}
          data-tour="readings-new"
          onClick={() => {
            onCreatingChange(true)
          }}
        >
          {text.newReading}
        </Button>
      </header>

      <div className="rd-body" data-tour="readings-shelves">
        {readings === null ? (
          <DataState data={data} onRetry={props.onRetry} />
        ) : readings.length === 0 ? (
          <EmptyState
            action={
              <Button
                icon={<Plus aria-hidden="true" />}
                onClick={() => {
                  onCreatingChange(true)
                }}
              >
                {text.newReading}
              </Button>
            }
          >
            {text.empty}
          </EmptyState>
        ) : (
          <div className="rd-shelves" data-stagger={entering ? '' : undefined}>
            {shelves.map((shelf, index) => (
              <Shelf
                key={shelf.status}
                shelf={shelf}
                index={index}
                highlighted={highlighted}
                {...props}
              />
            ))}
          </div>
        )}
      </div>

      {creating ? (
        <NewReadingDialog
          onClose={() => {
            onCreatingChange(false)
          }}
          onCreate={onCreate}
        />
      ) : null}
    </div>
  )
}

function DataState({ data, onRetry }: { data: ReadingsData; onRetry: () => void }) {
  if (data.status === 'error') {
    return (
      <div className="rd-state" role="alert">
        <p>{text.loadError}</p>
        <Button size="sm" onClick={onRetry}>
          {text.retry}
        </Button>
      </div>
    )
  }
  return (
    <p className="rd-state" role="status">
      <Spinner size={14} label={null} />
      {data.status === 'building' ? text.building(data.indexed, data.total) : text.loading}
    </p>
  )
}

function Shelf({
  shelf,
  index,
  highlighted,
  ...props
}: ReadingsScreenProps & { shelf: ReadingShelf; index: number; highlighted: VaultPath | null }) {
  const heading = useId()
  return (
    <section
      className="rd-shelf"
      aria-labelledby={heading}
      data-status={shelf.status}
      style={{ '--i': index } as CSSProperties}
    >
      <h2 id={heading} className="rd-shelf-title">
        {text.shelf[shelf.status]}
        <span className="rd-shelf-count">{text.shelfCount(shelf.items.length)}</span>
      </h2>
      {shelf.items.length === 0 ? (
        <p className="rd-shelf-empty">{text.shelfEmpty[shelf.status]}</p>
      ) : (
        <ul className="rd-rows">
          {shelf.items.map((reading) => (
            <Row
              key={reading.path}
              reading={reading}
              highlighted={reading.path === highlighted}
              {...props}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function Row({
  reading,
  highlighted,
  noteHref,
  onOpenNote,
  onSetStatus,
}: ReadingsScreenProps & { reading: IndexedReading; highlighted: boolean }) {
  const Icon = reading.kind === undefined ? FileText : KIND_ICON[reading.kind]
  const next = nextStatus(reading.status)
  const host = reading.url === undefined ? null : readingHost(reading.url)
  const badLink = reading.issues.some((issue) => issue.field === 'url')
  return (
    <li
      className="rd-row"
      data-status={reading.status}
      data-highlight={highlighted ? '' : undefined}
    >
      <span className="rd-kind" aria-hidden="true">
        <Icon />
      </span>
      <div className="rd-main">
        <a
          className="rd-title"
          href={noteHref(reading.path)}
          onClick={(event) => {
            if (withModifier(event)) return
            event.preventDefault()
            onOpenNote(reading.path)
          }}
        >
          {reading.title}
        </a>
        <p className="rd-meta">
          {reading.kind === undefined ? null : <span>{text.kind[reading.kind]}</span>}
          {host !== null ? (
            <span className="rd-host" translate="no">
              {host}
            </span>
          ) : null}
          {badLink ? <span className="rd-bad">{text.badLink}</span> : null}
          {reading.added === undefined ? null : (
            <span className="ui-num">{text.added(addedText(reading.added))}</span>
          )}
        </p>
      </div>
      <div className="rd-actions">
        {reading.url === undefined || host === null ? null : (
          // The person's own click opens the link, in another tab that cannot reach this one.
          <a
            className="ui-button rd-link"
            data-variant="ghost"
            data-size="sm"
            href={reading.url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            aria-label={text.openLinkLabel(host)}
            title={reading.url}
          >
            <ExternalLink aria-hidden="true" />
            <span className="ui-button-label">{text.openLink}</span>
          </a>
        )}
        {next === null ? null : (
          <Button
            size="sm"
            aria-label={text.moveLabel(text.move[next], reading.title)}
            onClick={() => {
              onSetStatus(reading, next)
            }}
          >
            {text.move[next]}
          </Button>
        )}
        <MoreMenu label={text.stateMenu(reading.title)}>
          <MenuItem
            icon={<FileText aria-hidden="true" />}
            onSelect={() => {
              onOpenNote(reading.path)
            }}
          >
            {text.openNote}
          </MenuItem>
          <MenuSeparator />
          <MenuLabel>{text.stateGroup}</MenuLabel>
          <MenuRadioGroup
            value={reading.status}
            values={READING_STATUSES}
            onValueChange={(status) => {
              if (status !== reading.status) onSetStatus(reading, status)
            }}
          >
            {READING_STATUSES.map((status) => (
              <MenuRadioItem key={status} value={status}>
                {text.stateChoice[status]}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MoreMenu>
      </div>
    </li>
  )
}
