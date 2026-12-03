import { Check, FilePlus2, Plus, Save, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSession, useSessionDraft, useVaultIndex } from '@/session'
import { Button, Notice, Spinner } from '@/ui'
import { Field, GuideDialog, GuideStep, GuideSteps } from '@/ui/Guide'
import { ReorderList } from '@/ui/ReorderList'
import {
  composedNoteText,
  createPlannedTrack,
  isLinkTarget,
  noteFileName,
  planTrack,
  plannedTrackPath,
  readNote,
  readTrackItems,
  rewriteTrackItems,
  saveNoteBody,
  type NoteFile,
  type SearchHit,
  type TrackPlan,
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

export type TrackGuideMode = { kind: 'new' } | { kind: 'edit'; path: VaultPath }

export interface TrackGuideProps {
  open: boolean
  mode: TrackGuideMode
  onClose: () => void
  /** A new track was written at `path`. */
  onCreated: (path: VaultPath, title: string) => void
  /** The items of the track at `path` were saved. */
  onSaved: (path: VaultPath) => void
}

interface TrackDraft {
  step: number
  title: string
  description: string
  items: PickedItem[]
  /** Editing: the track as read when the guide opened; saving checks it has not changed. */
  base: NoteFile | null
  /** Editing: lines that repeat an earlier item; they leave the list. */
  repeated: number
  /** Editing: the guide's items when it opened, to tell whether anything changed. */
  initialKeys: string
  /** Editing: why the list was read again (the track changed outside the guide). */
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
 * "Nova trilha" and "Editar itens": a name and a description, then the items picked by searching
 * the vault and put in order, then a preview of exactly what is written. Editing changes only the
 * item lines of the track's note, and only if it did not change since the guide read it.
 */
export function TrackGuide({ open, mode, onClose, onCreated, onSaved }: TrackGuideProps) {
  const vault = useOpenVault()
  const key =
    mode.kind === 'new'
      ? `track-guide:${vault.info.vaultId}`
      : `track-items:${vault.info.vaultId}:${mode.path}`
  const draft = useSessionDraft<TrackDraft>(key, emptyDraft)
  const value = draft.value
  const dirty =
    mode.kind === 'new'
      ? value.title.trim() !== '' || value.description.trim() !== '' || value.items.length > 0
      : value.base !== null && keysOf(value.items) !== value.initialKeys
  return (
    <GuideDialog
      open={open}
      title={mode.kind === 'new' ? tracksStrings.newDialog.title : text.editTitle(value.title)}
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
            if (mode.kind === 'new') onCreated(path, value.title.trim())
            else onSaved(path)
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
  const editing = mode.kind === 'edit'
  const [loadFailed, setLoadFailed] = useState(false)

  // Editing: read the track (after the editor saves it) once per opening of a fresh draft.
  useEffect(() => {
    if (mode.kind !== 'edit' || draft.base !== null) return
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

  const names = editing ? text.editSteps : text.steps
  const offset = editing ? 1 : 0
  const step = draft.step
  const shown = step + offset // 0 name, 1 items, 2 review

  if (editing && draft.base === null) {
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
      {shown === 0 ? (
        <NameStep draft={draft} setDraft={setDraft} onNext={to(1)} />
      ) : shown === 1 ? (
        <ItemsStep
          draft={draft}
          setDraft={setDraft}
          index={index}
          {...(editing ? {} : { onBack: to(0) })}
          onNext={to(step + 1)}
        />
      ) : (
        <ReviewStep
          mode={mode}
          draft={draft}
          onBack={to(step - 1)}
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

function NameStep({
  draft,
  setDraft,
  onNext,
}: {
  draft: TrackDraft
  setDraft: Setter
  onNext: () => void
}) {
  const [tried, setTried] = useState(false)
  const nameError =
    draft.title.trim() === '' || noteFileName(draft.title) === null
      ? tracksStrings.newDialog.nameMissing
      : null
  const shownError = tried ? nameError : null
  return (
    <GuideStep
      stepKey="name"
      title={text.nameStep}
      intro={text.nameIntro}
      nextLabel={text.continue}
      error={shownError}
      onNext={() => {
        setTried(true)
        if (nameError === null) onNext()
      }}
    >
      <Field label={tracksStrings.newDialog.name} hint={text.nameHint} error={shownError}>
        {(control) => (
          <input
            {...control}
            className="ui-input"
            value={draft.title}
            autoComplete="off"
            onChange={(event) => {
              const title = event.target.value
              setDraft((previous) => ({ ...previous, title }))
            }}
          />
        )}
      </Field>
      <Field label={text.description} hint={text.descriptionHint} optional>
        {(control) => (
          <textarea
            {...control}
            className="ui-input"
            rows={3}
            value={draft.description}
            onChange={(event) => {
              const description = event.target.value
              setDraft((previous) => ({ ...previous, description }))
            }}
          />
        )}
      </Field>
    </GuideStep>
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

/** The file a new track will be, or the body an edit will save: what the preview shows. */
function useOutcome(mode: TrackGuideMode, draft: TrackDraft) {
  const vault = useOpenVault()
  const plan = useMemo<TrackPlan | null>(() => {
    if (mode.kind !== 'new') return null
    try {
      return planTrack({
        title: draft.title,
        description: draft.description,
        targets: draft.items.map((item) => item.target ?? ''),
      })
    } catch {
      return null
    }
  }, [draft.description, draft.items, draft.title, mode.kind])
  const body = useMemo(() => {
    if (mode.kind !== 'edit' || draft.base === null) return null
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
  }, [draft.base, draft.items, mode.kind])
  const [path, setPath] = useState<VaultPath | null>(null)
  useEffect(() => {
    if (plan === null) return
    let alive = true
    plannedTrackPath(vault.fs, plan).then(
      (next) => {
        if (alive) setPath(next)
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [plan, vault])
  return { plan, body, path }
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
  /** Editing: the track changed since it was read; start over from what it holds now. */
  reload: () => void
}) {
  const vault = useOpenVault()
  const session = useSession()
  const { plan, body, path } = useOutcome(mode, draft)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const wanted = mode.kind === 'new' ? `tracks/${noteFileName(draft.title) ?? ''}` : mode.path
  const shownPath = mode.kind === 'new' ? path : mode.path
  const fileText =
    mode.kind === 'new'
      ? (plan?.text ?? '')
      : draft.base === null || body === null
        ? ''
        : composedNoteText(draft.base, body)

  const run = async () => {
    setBusy(true)
    setFailure(null)
    try {
      if (mode.kind === 'new') {
        if (plan === null) throw new Error('no plan')
        const created = await createPlannedTrack(vault.fs, plan)
        finish(created.path)
        return
      }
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
      title={mode.kind === 'new' ? text.reviewStep : text.reviewEditStep}
      intro={mode.kind === 'new' ? text.reviewIntro : text.reviewEditIntro}
      onBack={onBack}
      nextLabel={mode.kind === 'new' ? text.create : text.save}
      nextIcon={mode.kind === 'new' ? <FilePlus2 /> : <Save />}
      nextBusy={busy}
      nextDisabled={mode.kind === 'new' ? plan === null || path === null : body === null}
      error={failure}
      onNext={() => {
        void run()
      }}
    >
      <dl className="trk-review">
        <dt>{text.file}</dt>
        <dd>
          <code className="trk-review-path" data-testid="track-preview-path">
            {shownPath ?? '…'}
          </code>
          {mode.kind === 'new' && path !== null && path !== wanted ? (
            <p className="trk-quiet">{text.fileTaken}</p>
          ) : null}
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
          {mode.kind === 'edit' && draft.repeated > 0 ? (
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
