import type { Editor } from '@tiptap/core'
import { Link2, Pencil } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, IconButton, Notice } from '@/ui'
import { useBacklinks } from '@/features/notes/backlinks/BacklinksPanel'
import type { FileActions } from '@/features/notes/files/actions'
import { NameField } from '@/features/notes/files/NameField'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import type { NoteEditorContext } from '@/features/notes/editor/context'
import { NoteEditor } from '@/features/notes/editor/NoteEditor'
import { notesStrings } from '@/features/notes/strings'
import type { NotesRuntime } from '@/features/notes/workspace/runtime'
import { ConflictView } from './ConflictView'
import { MissingView } from './MissingView'
import { SaveStatus } from './SaveStatus'

const text = notesStrings

export type Announce = (message: string, tone?: 'positive' | 'negative') => void

export interface NoteViewProps {
  runtime: NotesRuntime
  path: VaultPath
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  open: (path: VaultPath) => void
  closeTab: (path: VaultPath) => void
  /** Called when the tab of this note is to close because its text was discarded. */
  discarded: (next: VaultPath | null) => void
  announce: Announce
  files: FileActions
  /** Whether the backlinks are shown beside (or over, on a phone) the note. */
  backlinksOpen: boolean
  onToggleBacklinks: () => void
  onEditor?: (editor: Editor | null) => void
}

export function noteTitle(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

function folderOf(path: VaultPath): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

function NoteHeader({
  path,
  headingRef,
  files,
  children,
}: {
  path: VaultPath
  headingRef: Ref<HTMLHeadingElement>
  /** Given when the title can be renamed in place. */
  files?: FileActions
  children?: ReactNode
}) {
  const folder = folderOf(path)
  const [renaming, setRenaming] = useState(false)

  useEffect(() => {
    if (files === undefined) return
    return files.onRequest((request) => {
      if (request.type === 'rename' && request.path === path) setRenaming(true)
    })
  }, [files, path])

  return (
    <header className="note-head">
      <p className="note-folder">
        {folder === '' ? text.note.folderRoot : folder.split('/').join(' / ')}
      </p>
      <div className="note-title-row">
        {renaming && files !== undefined ? (
          <NameField
            kind="note"
            className="note-title-field"
            initial={noteTitle(path)}
            label={text.rename.label}
            onCommit={async (typed) => {
              const outcome = await files.rename(path, 'note', typed)
              if (outcome.ok) setRenaming(false)
              return outcome.ok
            }}
            onCancel={() => {
              setRenaming(false)
            }}
          />
        ) : (
          <div className="note-title-line">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="note-title"
              onKeyDown={(event) => {
                if (event.key === 'F2' && files !== undefined) {
                  event.preventDefault()
                  setRenaming(true)
                }
              }}
            >
              {noteTitle(path)}
            </h1>
            {files === undefined ? null : (
              <IconButton
                className="note-title-edit"
                label={text.rename.edit}
                shortcut="F2"
                icon={<Pencil />}
                onClick={() => {
                  setRenaming(true)
                }}
              />
            )}
          </div>
        )}
        {children}
      </div>
    </header>
  )
}

function BacklinksToggle({
  path,
  open,
  onToggle,
}: {
  path: VaultPath
  open: boolean
  onToggle: () => void
}) {
  const data = useBacklinks(path)
  const count = data.status === 'ready' ? data.value.backlinks.length : null
  return (
    <button
      type="button"
      className="note-backlinks-toggle"
      aria-pressed={open}
      aria-label={`${open ? text.backlinks.hide : text.backlinks.show}${count === null ? '' : ` (${String(count)})`}`}
      title={open ? text.backlinks.hide : text.backlinks.show}
      onClick={onToggle}
    >
      <Link2 aria-hidden="true" />
      <span>{count ?? '–'}</span>
    </button>
  )
}

/** One note in the notes area: its header with the save state, then the editor or a decision. */
export function NoteView(props: NoteViewProps) {
  const { runtime, path, headingRef } = props
  const snapshot = useSyncExternalStore(runtime.workspace.subscribe, runtime.workspace.getSnapshot)
  const entry = snapshot.entries.get(path)

  if (entry === undefined || entry.kind === 'loading') {
    return (
      <article className="note" aria-busy="true">
        <NoteHeader path={path} headingRef={headingRef}>
          <p className="note-status" data-tone="busy">
            {text.note.loading}
          </p>
        </NoteHeader>
        <div className="note-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      </article>
    )
  }

  if (entry.kind === 'failed') {
    return (
      <article className="note">
        <NoteHeader path={path} headingRef={headingRef} />
        <div className="note-problem">
          <Notice tone="negative" role="alert">
            {entry.code === 'not-found' ? text.note.notFound : text.note.unreadable}
          </Notice>
          <Button
            onClick={() => {
              props.closeTab(path)
            }}
          >
            {text.note.closeTab}
          </Button>
        </div>
      </article>
    )
  }

  return <OpenNote {...props} buffer={entry.buffer} />
}

function OpenNote({
  runtime,
  buffer,
  headingRef,
  apple,
  open,
  discarded,
  announce,
  files,
  backlinksOpen,
  onToggleBacklinks,
  onEditor,
}: NoteViewProps & { buffer: NoteBuffer }) {
  const view = useSyncExternalStore(buffer.subscribe, buffer.getView)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // A note just created takes the keyboard focus, once.
  const [focus] = useState(() => runtime.takeFocus(buffer.path))

  const context = useMemo<NoteEditorContext>(
    () => ({
      path: () => buffer.path,
      links: {
        resolve: (target, from) => runtime.links.resolve(target, from),
        suggest: (query, from) => runtime.links.suggest(query, from),
        subscribe: (listener) => runtime.links.subscribe(listener),
        whenLoaded: () => runtime.links.whenLoaded(),
      },
      openNote: open,
      createLinkedNote: (target) => {
        runtime.workspace.createLinkedNote(target, buffer.path).then(
          (created) => {
            announce(text.notices.linkCreated(noteTitle(created)), 'positive')
            runtime.requestFocus(created)
            open(created)
          },
          () => {
            announce(text.notices.linkCreateFailed, 'negative')
          },
        )
      },
      images: runtime.images,
      addAttachment: (file) => runtime.storeAttachment(file),
      linkTextFor: (target, from) => runtime.links.linkTextFor(target, from),
      announce,
      apple,
    }),
    [announce, apple, buffer, open, runtime],
  )

  const act = (work: () => Promise<void>, failed: string) => {
    setBusy(true)
    setFailure(null)
    work().then(
      () => {
        setBusy(false)
      },
      () => {
        setBusy(false)
        setFailure(failed)
      },
    )
  }

  const status = view.status
  let body: ReactNode
  if (status.kind === 'conflict') {
    body = (
      <ConflictView
        mine={buffer.mine()}
        theirs={status.theirs}
        busy={busy}
        failure={failure}
        onKeepMine={() => {
          act(() => buffer.keepMine(), text.conflict.copyFailed)
        }}
        onTakeTheirs={() => {
          act(() => buffer.takeTheirs(), text.conflict.copyFailed)
        }}
        onKeepBoth={() => {
          act(async () => {
            const copy = await buffer.keepBoth()
            if (copy === null) return
            announce(text.notices.copyOpened(noteTitle(copy.path)), 'positive')
            open(copy.path)
          }, text.conflict.copyFailed)
        }}
      />
    )
  } else if (status.kind === 'missing' && view.unsaved) {
    body = (
      <MissingView
        mine={buffer.mine()}
        busy={busy}
        failure={failure}
        onSaveCopy={() => {
          act(async () => {
            const copy = await buffer.saveCopy()
            if (copy === null) return
            announce(text.notices.copyOpened(noteTitle(copy.path)), 'positive')
            open(copy.path)
          }, text.missing.copyFailed)
        }}
        onDiscard={() => {
          discarded(runtime.workspace.discard(view.path))
        }}
      />
    )
  } else {
    body = (
      <>
        {status.kind === 'error' ? (
          <Notice
            tone="negative"
            role="alert"
            title={text.errors.title}
            action={
              <Button
                size="sm"
                onClick={() => {
                  void buffer.flush()
                }}
              >
                {text.errors.retry}
              </Button>
            }
          >
            {text.errors.body(status.code)} {text.errors.kept}
          </Notice>
        ) : null}
        <NoteEditor
          buffer={buffer}
          context={context}
          title={noteTitle(view.path)}
          editable={status.kind !== 'missing'}
          autoFocus={focus}
          {...(onEditor === undefined ? {} : { onEditor })}
        />
      </>
    )
  }

  return (
    <article className="note">
      <NoteHeader path={view.path} headingRef={headingRef} files={files}>
        <div className="note-head-tools">
          <SaveStatus view={view} />
          <BacklinksToggle path={view.path} open={backlinksOpen} onToggle={onToggleBacklinks} />
        </div>
      </NoteHeader>
      <div className="note-body">{body}</div>
    </article>
  )
}
