import { Check, Plus, Save, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSession, useSessionDraft, useVaultIndex } from '@/session'
import { Button, Notice, Spinner } from '@/ui'
import { Field, GuideDialog, GuideStep, GuideSteps } from '@/ui/Guide'
import { ReorderList } from '@/ui/ReorderList'
import {
  composedNoteText,
  isLinkTarget,
  readNote,
  readTrackItems,
  rewriteTrackItems,
  saveNoteBody,
  type NoteFile,
  type SearchHit,
  type VaultIndex,
} from '@/vault'
import { trackAt } from './data'
import {
  isPicked,
  linkTargetFor,
  searchCandidates,
  trackCandidates,
  type Candidate,
  type PickedItem,
} from './picker'
import { tracksStrings } from './strings'

const text = tracksStrings.guide

/** The track whose items are edited (a new roadmap is made by the "Novo roadmap" guide). */
export interface TrackGuideMode {
  kind: 'edit'
  path: VaultPath
}

export interface TrackGuideProps {
  open: boolean
  mode: TrackGuideMode
  onClose: () => void
  /** The items of the track at `path` were saved. */
  onSaved: (path: VaultPath) => void
}

interface TrackDraft {
  step: number
  title: string
  description: string
  items: PickedItem[]
  /** The track as read when the guide opened; saving checks it has not changed. */
  base: NoteFile | null
  /** Lines that repeat an earlier item; they leave the list. */
  repeated: number
  /** The guide's items when it opened, to tell whether anything changed. */
  initialKeys: string
  /** Why the list was read again (the track changed outside the guide). */
  notice?: string
}

function emptyDraft(): TrackDraft {
  return {
    step: 0,
    title: '',
    description: '',
    items: [],
    base: null,
    repeated: 0,
    initialKeys: '',
  }
}

function keysOf(items: readonly PickedItem[]): string {
  return items.map((item) => item.key).join('\n')
}

/**
 * "Editar itens" of an old track: the items picked by searching the vault and put in order, then
 * a preview of exactly what is written. Only the item lines of the track's note change, and only
 * if it did not change since the guide read it.
 */
export function TrackGuide({ open, mode, onClose, onSaved }: TrackGuideProps) {
  const vault = useOpenVault()
  const key = `track-items:${vault.info.vaultId}:${mode.path}`
  const draft = useSessionDraft<TrackDraft>(key, emptyDraft)
  const value = draft.value
  const dirty = value.base !== null && keysOf(value.items) !== value.initialKeys
  return (
    <GuideDialog
      open={open}
      title={text.editTitle(value.title)}
      dirty={dirty}
      onClose={(discard) => {
        if (discard) draft.clear()
        onClose()
      }}
    >
      {open ? (
        <TrackGuideFlow
          key={key}
          mode={mode}
          draft={value}
          setDraft={draft.set}
          finish={(path) => {
            draft.clear()
            onClose()
            onSaved(path)
          }}
        />
      ) : null}
    </GuideDialog>
  )
}

type Setter = (next: TrackDraft | ((previous: TrackDraft) => TrackDraft)) => void

function TrackGuideFlow({
  mode,
  draft,
  setDraft,
  finish,
}: {
  mode: TrackGuideMode
  draft: TrackDraft
  setDraft: Setter
  finish: (path: VaultPath) => void
}) {
  const vault = useOpenVault()
  const session = useSession()
  const index = useVaultIndex()
  const [loadFailed, setLoadFailed] = useState(false)

  // Editing: read the track (after the editor saves it) once per opening of a fresh draft.
  useEffect(() => {
    if (draft.base !== null) return
    let alive = true
    const load = async () => {
      await session.flushPending(mode.path)
      const note = await readNote(vault.fs, mode.path)
      const tracks = (await index?.tracks()) ?? []
      const track = trackAt(tracks, mode.path)
      // This guide rewrites the item lines in place, which would scramble a roadmap's blocks.
      if (track?.format === 'roadmap') throw new Error('a roadmap is edited as a roadmap')
      const entries = readTrackItems(note.body)
      const seen = new Set<string>()
      const items: PickedItem[] = []
      let repeated = 0
      for (const entry of entries) {
        const known = track?.items.find(
          (item) => item.line === entry.line && item.target === entry.target,
        )
        const identity = known?.path ?? `?${entry.target}`
        if (seen.has(identity.toLowerCase())) {
          repeated++
          continue
        }
        seen.add(identity.toLowerCase())
        const kind = known?.kind
        items.push({
          key: `line:${String(entry.line)}`,
          kind:
            kind === 'note' || kind === 'lesson' || kind === 'problem' || kind === 'course'
              ? kind
              : 'other',
          title: known?.title ?? entry.alias ?? entry.target,
          path: known?.path ?? null,
          line: entry.line,
        })
      }
      if (!alive) return
      setDraft((previous) => ({
        step: 0,
        title: track?.title ?? note.path.slice(note.path.lastIndexOf('/') + 1, -'.md'.length),
        description: '',
        items,
        base: note,
        repeated,
        initialKeys: keysOf(items),
        ...(previous.notice === undefined ? {} : { notice: previous.notice }),
      }))
    }
    load().catch(() => {
      if (alive) setLoadFailed(true)
    })
    return () => {
      alive = false
    }
  }, [draft.base, index, mode, session, setDraft, vault])

  const names = text.editSteps
  const step = draft.step // 0 items, 1 review

  if (draft.base === null) {
    return loadFailed ? (
      <Notice tone="negative" role="alert">
        {text.notOpen}
      </Notice>
    ) : (
      <p className="trk-state" role="status">
        <Spinner size={14} label={null} />
        {tracksStrings.loading}
      </p>
    )
  }

  const go = (next: number) => {
    setDraft((previous) => ({ ...previous, step: next }))
  }
  const to = (next: number) => () => {
    go(next)
  }

  return (
    <>
      <GuideSteps names={names} current={step} />
      {step === 0 ? (
        <ItemsStep draft={draft} setDraft={setDraft} index={index} onNext={to(1)} />
      ) : (
        <ReviewStep
          mode={mode}
          draft={draft}
          onBack={to(0)}
          finish={finish}
          reload={() => {
            // The track changed outside the guide: read it again and say so on the list.
            setDraft({ ...emptyDraft(), notice: text.changed })
          }}
        />
      )}
    </>
  )
}

type Candidates =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: Candidate[] }

function useCandidates(index: VaultIndex | null): Candidates {
  const [state, setState] = useState<Candidates>({ status: 'loading' })
  useEffect(() => {
    if (index === null) return
    let alive = true
    Promise.all([index.notes(), index.problems(), index.courses()]).then(
      ([notes, problems, courses]) => {
        if (alive) setState({ status: 'ready', items: trackCandidates(notes, problems, courses) })
      },
      () => {
        if (alive) setState({ status: 'error' })
      },
    )
    return () => {
      alive = false
    }
  }, [index])
  return state
}

function ItemsStep({
  draft,
  setDraft,
  index,
  onBack,
  onNext,
}: {
  draft: TrackDraft
  setDraft: Setter
  index: VaultIndex | null
  onBack?: () => void
  onNext: () => void
}) {
  const candidates = useCandidates(index)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<{ query: string; found: SearchHit[] }>({ query: '', found: [] })
  const [problem, setProblem] = useState<string | null>(null)

  // The text of notes matches too, a moment after typing stops.
  useEffect(() => {
    if (index === null || query.trim() === '') return
    let alive = true
    const timer = setTimeout(() => {
      index.search(query, 20).then(
        (found) => {
          if (alive) setHits({ query, found })
        },
        () => undefined,
      )
    }, 150)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [index, query])

  const all = useMemo(() => (candidates.status === 'ready' ? candidates.items : []), [candidates])
  const results = useMemo(
    () => searchCandidates(all, query, hits.query === query ? hits.found : []),
    [all, query, hits],
  )

  const add = async (candidate: Candidate) => {
    setProblem(null)
    const target = await linkTargetFor(candidate, all, async (name) =>
      index === null ? null : index.resolveLink(name, 'tracks/_.md'),
    )
    if (!isLinkTarget(target)) {
      setProblem(text.unlinkable(candidate.title))
      return
    }
    setDraft((previous) =>
      isPicked(previous.items, candidate)
        ? previous
        : {
            ...previous,
            items: [
              ...previous.items,
              {
                key: `path:${candidate.path}`,
                kind: candidate.kind,
                title: candidate.title,
                path: candidate.path,
                target,
              },
            ],
          },
    )
  }

  return (
    <GuideStep
      stepKey="items"
      title={text.itemsStep}
      intro={text.itemsIntro}
      {...(onBack === undefined ? {} : { onBack })}
      nextLabel={text.continue}
      error={problem ?? draft.notice ?? null}
      onNext={onNext}
    >
      <Field label={text.search} hint={text.searchHint}>
        {(control) => (
          <div className="trk-search">
            <Search className="trk-search-icon" aria-hidden="true" />
            <input
              {...control}
              className="ui-input trk-search-input"
              type="search"
              value={query}
              autoComplete="off"
              onKeyDown={(event) => {
                // Enter adds the first result instead of leaving the step.
                if (event.key !== 'Enter') return
                event.preventDefault()
                const first = results.find((item) => !isPicked(draft.items, item))
                if (first !== undefined) void add(first)
              }}
              onChange={(event) => {
                setQuery(event.target.value)
              }}
            />
          </div>
        )}
      </Field>
      <section
        className="trk-results"
        aria-label={query.trim() === '' ? text.suggestions : text.results}
      >
        {candidates.status === 'loading' ? (
          <p className="trk-quiet" role="status">
            <Spinner size={12} label={null} /> {text.loadingCandidates}
          </p>
        ) : candidates.status === 'error' ? (
          <p className="trk-error">{text.candidatesFailed}</p>
        ) : all.length === 0 ? (
          <p className="trk-quiet">{text.noCandidates}</p>
        ) : results.length === 0 ? (
          <p className="trk-quiet" role="status">
            {text.noResults(query.trim())}
          </p>
        ) : (
          <ul className="trk-result-list">
            {results.map((candidate) => {
              const picked = isPicked(draft.items, candidate)
              return (
                <li key={candidate.path} className="trk-result">
                  <span className="trk-result-kind" data-kind={candidate.kind}>
                    {text.kind[candidate.kind]}
                  </span>
                  <span className="trk-result-main">
                    <span className="trk-result-title">{candidate.title}</span>
                    <span className="trk-quiet trk-result-place">{candidate.place}</span>
                  </span>
                  {picked ? (
                    <span className="trk-quiet trk-result-in">
                      <Check aria-hidden="true" /> {text.inTrack}
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      icon={<Plus />}
                      aria-label={text.add(candidate.title)}
                      onClick={() => {
                        void add(candidate)
                      }}
                    >
                      {text.addShort}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
      <section className="trk-picked" aria-label={text.pickedList}>
        <h4 className="trk-picked-head">{text.picked(draft.items.length)}</h4>
        {draft.items.length === 0 ? (
          <p className="trk-quiet">{text.nothingPicked}</p>
        ) : (
          <ReorderList
            label={text.pickedList}
            items={draft.items}
            itemKey={(item) => item.key}
            itemName={(item) => item.title}
            onMove={(from, to) => {
              setDraft((previous) => {
                const items = [...previous.items]
                const [moved] = items.splice(from, 1)
                if (moved !== undefined) items.splice(to, 0, moved)
                return { ...previous, items }
              })
            }}
            onRemove={(at) => {
              setDraft((previous) => ({
                ...previous,
                items: previous.items.filter((_, index) => index !== at),
              }))
            }}
            renderItem={(item, at) => (
              <span className="trk-picked-item">
                <span className="trk-item-number" aria-hidden="true">
                  {String(at + 1).padStart(2, '0')}
                </span>
                <span className="trk-result-kind" data-kind={item.kind}>
                  {text.kind[item.kind]}
                </span>
                <span className="trk-result-title">{item.title}</span>
              </span>
            )}
          />
        )}
      </section>
    </GuideStep>
  )
}

/** The body the edit will save: what the preview shows. */
function useOutcome(draft: TrackDraft): string | null {
  return useMemo(() => {
    if (draft.base === null) return null
    try {
      return rewriteTrackItems(
        draft.base.body,
        draft.items.map((item) =>
          item.line === undefined ? { target: item.target ?? '' } : { line: item.line },
        ),
      )
    } catch {
      return null
    }
  }, [draft.base, draft.items])
}

function ReviewStep({
  mode,
  draft,
  onBack,
  finish,
  reload,
}: {
  mode: TrackGuideMode
  draft: TrackDraft
  onBack: () => void
  finish: (path: VaultPath) => void
  /** The track changed since it was read; start over from what it holds now. */
  reload: () => void
}) {
  const vault = useOpenVault()
  const session = useSession()
  const body = useOutcome(draft)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const fileText = draft.base === null || body === null ? '' : composedNoteText(draft.base, body)

  const run = async () => {
    setBusy(true)
    setFailure(null)
    try {
      if (draft.base === null || body === null) throw new Error('no body')
      await session.flushPending(mode.path)
      const result = await saveNoteBody(vault.fs, draft.base, body)
      if (result.status === 'saved') finish(mode.path)
      else if (result.status === 'conflict') reload()
      else setFailure(text.missing)
    } catch {
      setFailure(text.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <GuideStep
      stepKey="review"
      title={text.reviewEditStep}
      intro={text.reviewEditIntro}
      onBack={onBack}
      nextLabel={text.save}
      nextIcon={<Save />}
      nextBusy={busy}
      nextDisabled={body === null}
      error={failure}
      onNext={() => {
        void run()
      }}
    >
      <dl className="trk-review">
        <dt>{text.file}</dt>
        <dd>
          <code className="trk-review-path" data-testid="track-preview-path">
            {mode.path}
          </code>
        </dd>
        <dt>{text.order}</dt>
        <dd>
          <ol className="trk-review-items">
            {draft.items.map((item) => (
              <li key={item.key}>
                <span className="trk-result-kind" data-kind={item.kind}>
                  {text.kind[item.kind]}
                </span>{' '}
                {item.title}
              </li>
            ))}
          </ol>
          {draft.repeated > 0 ? (
            <p className="trk-quiet">{text.repeatedOut(draft.repeated)}</p>
          ) : null}
        </dd>
      </dl>
      <details className="trk-review-text">
        <summary>{text.fileText}</summary>
        <pre>{fileText}</pre>
      </details>
    </GuideStep>
  )
}
