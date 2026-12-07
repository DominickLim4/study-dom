import { Search } from 'lucide-react'
import { useEffect, useId, useMemo, useState, type Ref } from 'react'
import { Button, Spinner } from '@/ui'
import { isLinkTarget, type RoadmapLink, type SearchHit, type VaultIndex } from '@/vault'
import {
  candidateKey,
  isLinkHeading,
  linkFor,
  searchCandidates,
  trackCandidates,
  type Candidate,
} from './picker'
import { roadmapStrings as text } from './roadmap-strings'

// Finding a note, lesson, problem, course or section of a course to link to a block: by title (and
// by text, through the index's search), each written as the link the roadmap's reader resolves
// back to it.

type Candidates =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: Candidate[] }

function useCandidates(index: VaultIndex | null): Candidates {
  const [state, setState] = useState<Candidates>({ status: 'loading' })
  useEffect(() => {
    if (index === null) return
    let alive = true
    Promise.all([index.noteList(), index.problems(), index.courses()]).then(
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

export interface ItemPickerProps {
  index: VaultIndex | null
  /** The track's path, for resolving links as its reader does. */
  from: string
  /** What is already linked, by linkKey, shown as such. */
  linked: ReadonlySet<string>
  onPick: (link: RoadmapLink, candidate: Candidate) => void
  /** The field's label and placeholder; the editor's by default. */
  label?: string
  placeholder?: string
  /** Shows results only while something is typed (and clears the field after a pick). */
  quiet?: boolean
  /** A pick is being written: nothing else can be picked. */
  busy?: boolean
  /** The key that brings the focus to the field, announced on it ('/'). */
  shortcut?: string
  inputRef?: Ref<HTMLInputElement>
}

export function ItemPicker({
  index,
  from,
  linked,
  onPick,
  label = text.search,
  placeholder = text.searchHint,
  quiet = false,
  busy = false,
  shortcut,
  inputRef,
}: ItemPickerProps) {
  const candidates = useCandidates(index)
  const field = useId()
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<{ query: string; found: SearchHit[] }>({ query: '', found: [] })
  const [problem, setProblem] = useState<string | null>(null)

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
    () => searchCandidates(all, query, hits.query === query ? hits.found : [], 8),
    [all, query, hits],
  )
  const typed = query.trim() !== ''

  const add = async (candidate: Candidate) => {
    if (busy) return
    setProblem(null)
    const link = await linkFor(candidate, all, async (name) =>
      index === null ? null : index.resolveLink(name, from),
    )
    if (
      !isLinkTarget(link.target) ||
      (link.heading !== undefined && !isLinkHeading(link.heading))
    ) {
      setProblem(text.unlinkable(candidate.title))
      return
    }
    onPick(link, candidate)
    if (quiet) setQuery('')
  }

  return (
    <div className="rm-picker">
      <label className="rm-label" htmlFor={field}>
        {label}
      </label>
      <div className="rm-search">
        <Search className="rm-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          id={field}
          className="ui-input rm-search-input"
          type="search"
          value={query}
          autoComplete="off"
          placeholder={placeholder}
          aria-keyshortcuts={shortcut}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query !== '') {
              // Esc empties the field first; with nothing typed it closes the panel.
              event.preventDefault()
              setQuery('')
            } else if (event.key === 'Enter' && typed) {
              event.preventDefault()
              const first = results.find((candidate) => !linked.has(candidateKey(candidate)))
              if (first !== undefined) void add(first)
            }
          }}
        />
      </div>
      {problem === null ? null : (
        <p className="rm-error" role="alert">
          {problem}
        </p>
      )}
      {candidates.status === 'loading' ? (
        <p className="rm-quiet" role="status">
          <Spinner size={12} label={null} /> {text.searching}
        </p>
      ) : candidates.status === 'error' ? (
        <p className="rm-error">{text.searchFailed}</p>
      ) : all.length === 0 ? (
        <p className="rm-quiet">{text.noCandidates}</p>
      ) : quiet && !typed ? null : results.length === 0 ? (
        <p className="rm-quiet" role="status">
          {text.noResults(query.trim())}
        </p>
      ) : (
        <ul className="rm-results">
          {results.map((candidate) => {
            const key = candidateKey(candidate)
            const taken = linked.has(key)
            return (
              <li key={key} className="rm-result">
                <span className="rm-result-main">
                  <span className="rm-result-title">{candidate.title}</span>
                  <span className="rm-quiet">
                    {text.kind[candidate.kind]} · {candidate.place}
                  </span>
                </span>
                {taken ? (
                  <span className="rm-quiet">{text.linked}</span>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={text.add(candidate.title)}
                    disabled={busy}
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
    </div>
  )
}
