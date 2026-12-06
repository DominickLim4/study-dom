import { CircleCheck } from 'lucide-react'
import { useId, useState, type CSSProperties, type MouseEvent, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, Spinner } from '@/ui'
import { useEntrance } from '@/ui/motion'
import type { HealthFinding, HealthGroup, HealthReport } from '@/vault'
import {
  canCreateNote,
  healthStrings as text,
  healthSummary,
  kindWords,
  lineText,
  problemIssueText,
  readingIssueText,
} from './strings'
import './health.css'

export type HealthData =
  | { status: 'loading' }
  | { status: 'building'; indexed: number; total: number }
  | { status: 'error' }
  | { status: 'ready'; report: HealthReport }

export type BrokenLink = Extract<HealthFinding, { kind: 'broken-link' }>

/** Where a finding opens: a note at a link or a card, a problem, a roadmap, any other file. */
export interface FindingPlace {
  finding: HealthFinding
  /** For a repeated card: which of its places. */
  source?: { path: VaultPath; line: number }
}

export interface HealthScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  data: HealthData
  onRetry: () => void
  /** The address of a place, for the link's href (opening in a new pane or tab). */
  placeHref: (place: FindingPlace) => string
  onOpen: (place: FindingPlace) => void
  /** "Criar a nota" of a broken link, by the path the editor uses for a link's note. */
  onCreateNote: (finding: BrokenLink) => void
}

/** Beyond this many, a section shows the first ones and a button for the rest. */
export const SHOWN_AT_FIRST = 50

function withModifier(event: MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
}

function folderOf(path: VaultPath): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/**
 * Saúde dos dados: what to tidy in the vault, by kind, each finding opening where it is. Derived
 * from the index; nothing here writes, except "Criar a nota" when the person asks.
 */
export function HealthScreen(props: HealthScreenProps) {
  const { headingRef, data, onRetry } = props
  const report = data.status === 'ready' ? data.report : null
  const entering = useEntrance(report !== null)
  return (
    <div className="hl">
      <h1 ref={headingRef} tabIndex={-1} className="hl-title">
        {text.title}
      </h1>
      {report === null ? (
        <DataState data={data} onRetry={onRetry} />
      ) : report.total === 0 ? (
        <div className="hl-calm" data-rise="">
          <CircleCheck className="hl-calm-mark" aria-hidden="true" />
          <div>
            <p className="hl-lede">{healthSummary([])}</p>
            <p className="hl-quiet">{text.calm}</p>
          </div>
        </div>
      ) : (
        <>
          <div className="hl-intro">
            <p className="hl-lede" data-rise="">
              {healthSummary(report.groups)}
            </p>
            <p className="hl-quiet">{text.quiet}</p>
          </div>
          <div className="hl-groups" data-stagger={entering ? '' : undefined}>
            {report.groups.map((group, index) => (
              <Group key={group.kind} group={group} index={index} {...props} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function DataState({ data, onRetry }: { data: HealthData; onRetry: () => void }) {
  if (data.status === 'error') {
    return (
      <div className="hl-state" role="alert">
        <p>{text.loadError}</p>
        <Button size="sm" onClick={onRetry}>
          {text.retry}
        </Button>
      </div>
    )
  }
  return (
    <p className="hl-state" role="status">
      <Spinner size={14} label={null} />
      {data.status === 'building' ? text.building(data.indexed, data.total) : text.loading}
    </p>
  )
}

function Group({
  group,
  index,
  ...props
}: HealthScreenProps & { group: HealthGroup; index: number }) {
  const heading = useId()
  const about = useId()
  const [all, setAll] = useState(false)
  const words = kindWords[group.kind]
  const shown = all ? group.findings : group.findings.slice(0, SHOWN_AT_FIRST)
  return (
    <section
      className="hl-group"
      aria-labelledby={heading}
      aria-describedby={about}
      data-kind={group.kind}
      style={{ '--i': index } as CSSProperties}
    >
      <h2 id={heading} className="hl-group-title">
        {words.title}
        <span className="hl-group-count">{text.count(group.count)}</span>
      </h2>
      <p id={about} className="hl-group-about">
        {words.about}
      </p>
      <ul className="hl-rows">
        {shown.map((finding, at) => (
          <Finding key={`${group.kind}:${String(at)}`} finding={finding} {...props} />
        ))}
      </ul>
      {shown.length < group.findings.length ? (
        <Button
          size="sm"
          variant="ghost"
          className="hl-more"
          onClick={() => {
            setAll(true)
          }}
        >
          {text.showAll(group.findings.length)}
        </Button>
      ) : null}
    </section>
  )
}

interface PlaceLinkProps {
  place: FindingPlace
  placeHref: HealthScreenProps['placeHref']
  onOpen: HealthScreenProps['onOpen']
  children: string
}

/** The finding's own link: a real link (a new tab or pane with a modifier), opened in place. */
function PlaceLink({ place, placeHref, onOpen, children }: PlaceLinkProps) {
  return (
    <a
      className="hl-place"
      href={placeHref(place)}
      onClick={(event) => {
        if (withModifier(event)) return
        event.preventDefault()
        onOpen(place)
      }}
    >
      {children}
    </a>
  )
}

function Finding({
  finding,
  placeHref,
  onOpen,
  onCreateNote,
}: HealthScreenProps & { finding: HealthFinding }) {
  const link = { placeHref, onOpen }
  switch (finding.kind) {
    case 'broken-link':
      return (
        <li className="hl-row">
          <div className="hl-main">
            <PlaceLink place={{ finding }} {...link}>
              {finding.title}
            </PlaceLink>
            <p className="hl-meta">
              <span className="ui-num">{lineText(finding.line)}</span>
              <span>{finding.embed ? text.embed(finding.target) : text.wants(finding.target)}</span>
            </p>
          </div>
          {canCreateNote(finding) ? (
            <Button
              size="sm"
              aria-label={text.createNoteLabel(finding.target, finding.title)}
              onClick={() => {
                onCreateNote(finding)
              }}
            >
              {text.createNote}
            </Button>
          ) : null}
        </li>
      )
    case 'orphan':
    case 'empty-file':
      return (
        <li className="hl-row">
          <div className="hl-main">
            <PlaceLink place={{ finding }} {...link}>
              {finding.title}
            </PlaceLink>
            <p className="hl-meta">
              <span>{text.inFolder(folderOf(finding.path))}</span>
            </p>
          </div>
        </li>
      )
    case 'broken-card':
      return (
        <li className="hl-row">
          <div className="hl-main">
            <PlaceLink place={{ finding }} {...link}>
              {finding.title}
            </PlaceLink>
            <p className="hl-meta">
              <span className="ui-num">{lineText(finding.line)}</span>
              <span className="hl-detail" translate="no">
                {finding.message}
              </span>
            </p>
          </div>
        </li>
      )
    case 'duplicate-card':
      return (
        <li className="hl-row">
          <div className="hl-main">
            <p className="hl-name" translate="no">
              {text.cardId(finding.id)}
            </p>
            <ul className="hl-sources">
              {finding.sources.map((source) => (
                <li key={`${source.path}:${String(source.line)}`}>
                  <PlaceLink place={{ finding, source }} {...link}>
                    {source.title}
                  </PlaceLink>
                  <span className="hl-meta-inline ui-num">{lineText(source.line)}</span>
                </li>
              ))}
            </ul>
          </div>
        </li>
      )
    case 'problem':
      return (
        <li className="hl-row">
          <div className="hl-main">
            <PlaceLink place={{ finding }} {...link}>
              {finding.title}
            </PlaceLink>
            <p className="hl-meta">
              {finding.issues.map((issue, at) => (
                <span key={`${issue.field}:${String(at)}`}>{problemIssueText(issue)}</span>
              ))}
            </p>
          </div>
        </li>
      )
    case 'track-item':
      return (
        <li className="hl-row">
          <div className="hl-main">
            <PlaceLink place={{ finding }} {...link}>
              {finding.title}
            </PlaceLink>
            <p className="hl-meta">
              <span>{text.wants(finding.target)}</span>
            </p>
          </div>
        </li>
      )
    case 'reading':
      return (
        <li className="hl-row">
          <div className="hl-main">
            <PlaceLink place={{ finding }} {...link}>
              {finding.title}
            </PlaceLink>
            <p className="hl-meta">
              {finding.issues.map((issue, at) => (
                <span key={`${issue.field}:${String(at)}`}>{readingIssueText(issue)}</span>
              ))}
            </p>
          </div>
        </li>
      )
  }
}
