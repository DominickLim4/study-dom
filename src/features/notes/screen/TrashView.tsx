import { ArchiveRestore, File, FileText, Folder } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode, type Ref } from 'react'
import type { VaultFS } from '@/platform/types'
import { Button, ConfirmDialog, EmptyState, Notice, Tooltip } from '@/ui'
import { TRASH_DIR, listTrash, pathKey, type TrashItem } from '@/vault'
import type { FileActions } from '@/features/notes/files/actions'
import { notesStrings } from '@/features/notes/strings'
import { changedWhen } from './changed-when'

const text = notesStrings.trash

type Listing = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: TrashItem[] }

function nameOf(item: TrashItem): string {
  const name = item.originalPath.slice(item.originalPath.lastIndexOf('/') + 1)
  return item.kind === 'file' && /\.md$/i.test(name) ? name.slice(0, -3) : name
}

function folderOf(item: TrashItem): string {
  const slash = item.originalPath.lastIndexOf('/')
  return slash === -1 ? notesStrings.files.root : item.originalPath.slice(0, slash)
}

/** True when a change notice may concern the trash. */
function touchesTrash(paths: string[]): boolean {
  const trash = pathKey(TRASH_DIR)
  return paths.some((path) => {
    const key = pathKey(path)
    return key === '' || trash.startsWith(key) || key.startsWith(trash)
  })
}

export interface TrashViewProps {
  fs: VaultFS
  actions: FileActions
  headingRef: Ref<HTMLHeadingElement>
}

/** What was deleted, newest first, to restore one by one or to empty for good. */
export function TrashView({ fs, actions, headingRef }: TrashViewProps) {
  const [listing, setListing] = useState<Listing>({ status: 'loading' })
  const [confirming, setConfirming] = useState(false)
  const [emptying, setEmptying] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const howtoId = useId()

  useEffect(() => {
    let alive = true
    let version = 0
    const read = () => {
      const mine = ++version
      listTrash(fs).then(
        (items) => {
          if (!alive || mine !== version) return
          setNow(Date.now())
          setListing({ status: 'ready', items })
        },
        () => {
          if (alive && mine === version) setListing({ status: 'error' })
        },
      )
    }
    read()
    const stop = fs.watch((paths) => {
      if (touchesTrash(paths)) read()
    })
    return () => {
      alive = false
      stop()
    }
  }, [fs])

  const items = listing.status === 'ready' ? listing.items : []

  let content: ReactNode
  if (listing.status === 'loading') {
    content = (
      <ul className="notes-recent-list" aria-busy="true">
        {[0, 1, 2].map((row) => (
          <li key={row} className="notes-recent-row notes-recent-placeholder" aria-hidden="true">
            <span />
            <span />
          </li>
        ))}
      </ul>
    )
  } else if (listing.status === 'error') {
    content = <Notice tone="negative">{text.loadFailed}</Notice>
  } else if (items.length === 0) {
    content = <EmptyState>{text.empty}</EmptyState>
  } else {
    content = (
      <ul className="notes-recent-list trash-list">
        {items.map((item) => {
          const Icon =
            item.kind === 'dir' ? Folder : /\.md$/i.test(item.originalPath) ? FileText : File
          const name = nameOf(item)
          // A previous version of a file still there comes back beside it, never over it.
          const previous = item.replaced === true
          const when = changedWhen(Date.parse(item.deletedAt), now)
          const restore = (
            <Button
              size="sm"
              icon={<ArchiveRestore aria-hidden="true" />}
              aria-label={previous ? text.restoreBesideLabel(name) : text.restoreLabel(name)}
              busy={restoring === item.id}
              disabled={restoring !== null && restoring !== item.id}
              onClick={() => {
                setRestoring(item.id)
                void actions.restore(item).finally(() => {
                  setRestoring(null)
                })
              }}
            >
              {previous ? text.restoreBeside : text.restore}
            </Button>
          )
          return (
            <li key={item.id} className="notes-recent-row trash-row">
              <Icon className="notes-recent-icon" aria-hidden="true" />
              <span className="notes-recent-name">
                <span className="notes-recent-title">{name}</span>
                <span className="notes-recent-folder">
                  {text.from(folderOf(item))} ·{' '}
                  {previous ? text.replacedAt(when) : text.deletedAt(when)}
                </span>
              </span>
              {previous ? <Tooltip content={text.restoreBesideHint}>{restore}</Tooltip> : restore}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <section className="notes-recent trash">
      <header className="notes-recent-head">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>
            {text.title}
          </h1>
          <p className="notes-recent-lead">
            {listing.status === 'ready'
              ? text.lead(items.length, items.filter((item) => item.replaced === true).length)
              : text.loading}
          </p>
        </div>
        <Button
          variant="danger"
          disabled={items.length === 0}
          onClick={() => {
            setConfirming(true)
          }}
        >
          {text.emptyAction}
        </Button>
      </header>
      {content}
      <section className="notes-howto" aria-labelledby={howtoId}>
        <h2 id={howtoId}>{text.howto.title}</h2>
        <dl>
          {text.howto.items.map((item) => (
            <div key={item.key}>
              <dt>
                <kbd>{item.key}</kbd>
              </dt>
              <dd>{item.text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={text.confirmTitle}
        description={text.confirmBody(items.length)}
        confirmLabel={text.confirm}
        busy={emptying}
        onConfirm={() => {
          setEmptying(true)
          void actions.emptyTrash().finally(() => {
            setEmptying(false)
            setConfirming(false)
          })
        }}
      />
    </section>
  )
}
