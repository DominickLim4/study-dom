import { FilePlus2, Link2Off } from 'lucide-react'
import { useCallback, useId, type ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import { Button, Notice } from '@/ui'
import { foldText, pathKey, type Backlink, type NoteMeta, type VaultIndex } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import './backlinks.css'

const text = notesStrings.backlinks

export interface BacklinksData {
  backlinks: Backlink[]
  /** Outgoing links of the note that point at nothing, one per target. */
  unresolved: string[]
}

/** Links to notes that do not exist yet; an embed of a missing image is not a note to create. */
export function unresolvedTargets(meta: NoteMeta | null): string[] {
  if (meta === null) return []
  const seen = new Set<string>()
  const targets: string[] = []
  for (const link of meta.links) {
    if (link.resolved !== null) continue
    const name = link.target.slice(link.target.lastIndexOf('/') + 1)
    const extension = /\.([^.]+)$/.exec(name)?.[1]
    if (extension !== undefined && extension.toLowerCase() !== 'md') continue
    const key = foldText(link.target)
    if (seen.has(key)) continue
    seen.add(key)
    targets.push(link.target)
  }
  return targets
}

/** The backlinks of `path` from the index, read again when they change. */
export function useBacklinks(path: VaultPath) {
  const read = useCallback(
    async (index: VaultIndex): Promise<BacklinksData> => {
      const [backlinks, meta] = await Promise.all([index.backlinks(path), index.note(path)])
      return { backlinks, unresolved: unresolvedTargets(meta) }
    },
    [path],
  )
  const affects = useCallback(
    (changed: VaultPath[]) => changed.some((other) => pathKey(other) === pathKey(path)),
    [path],
  )
  return useIndexData(read, affects)
}

function titleOf(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

function folderOf(path: VaultPath): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? notesStrings.files.root : path.slice(0, slash)
}

function Excerpt({ mention }: { mention: Backlink }) {
  const { context } = mention
  const start = Math.max(0, Math.min(mention.mention.start, context.length))
  const end = Math.max(start, Math.min(mention.mention.end, context.length))
  return (
    <p className="backlinks-context">
      {context.slice(0, start)}
      <mark>{context.slice(start, end)}</mark>
      {context.slice(end)}
    </p>
  )
}

export interface BacklinksPanelProps {
  path: VaultPath
  noteHref: (path: VaultPath) => string
  onOpen: (path: VaultPath) => void
  onCreate: (target: string) => void
  /** Rendered beside the heading (the close button). */
  actions?: ReactNode
}

/**
 * The notes that link to this one, one entry per mention with the sentence around it, and this
 * note's links that point at nothing yet, each with a way to create its note.
 */
export function BacklinksPanel({ path, noteHref, onOpen, onCreate, actions }: BacklinksPanelProps) {
  const data = useBacklinks(path)
  const headingId = useId()
  const unresolvedId = useId()

  let body: ReactNode
  if (data.status === 'loading') {
    body = (
      <div className="backlinks-loading" aria-busy="true">
        <p className="backlinks-muted" role="status">
          {text.loading}
        </p>
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </div>
    )
  } else if (data.status === 'error') {
    body = <Notice tone="negative">{text.failed}</Notice>
  } else {
    const { backlinks, unresolved } = data.value
    body = (
      <>
        {backlinks.length === 0 ? (
          <div className="backlinks-empty">
            <p>{text.empty}</p>
            <p className="backlinks-muted">{text.emptyHint}</p>
          </div>
        ) : (
          <ul className="backlinks-list">
            {backlinks.map((mention, at) => (
              <li key={`${mention.from}:${String(at)}`}>
                <a
                  className="backlinks-item"
                  href={noteHref(mention.from)}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey) return
                    event.preventDefault()
                    onOpen(mention.from)
                  }}
                >
                  <span className="backlinks-source">
                    <span className="backlinks-title">{titleOf(mention.from)}</span>
                    <span className="backlinks-folder">{folderOf(mention.from)}</span>
                  </span>
                  <Excerpt mention={mention} />
                </a>
              </li>
            ))}
          </ul>
        )}
        {unresolved.length === 0 ? null : (
          <section className="backlinks-unresolved" aria-labelledby={unresolvedId}>
            <h3 id={unresolvedId}>{text.unresolvedTitle}</h3>
            <p className="backlinks-muted">{text.unresolvedHint}</p>
            <ul>
              {unresolved.map((target) => (
                <li key={target}>
                  <Link2Off aria-hidden="true" />
                  <span className="backlinks-target">{target}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<FilePlus2 aria-hidden="true" />}
                    aria-label={text.createLabel(target)}
                    onClick={() => {
                      onCreate(target)
                    }}
                  >
                    {text.create}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    )
  }

  const count = data.status === 'ready' ? data.value.backlinks.length : null
  return (
    <aside className="backlinks" aria-labelledby={headingId}>
      <header className="backlinks-head">
        <h2 id={headingId} className="backlinks-heading">
          {text.title}
          {count === null ? null : (
            <>
              {' '}
              <span className="backlinks-count">{count}</span>
            </>
          )}
        </h2>
        {actions}
      </header>
      <div className="backlinks-scroll">{body}</div>
    </aside>
  )
}
