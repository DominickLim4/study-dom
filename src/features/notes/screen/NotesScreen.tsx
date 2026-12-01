import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from 'react'
import type { VaultPath } from '@/platform/types'
import { ConfirmDialog } from '@/ui'
import { notesStrings } from '@/features/notes/strings'
import type { NotesRuntime } from '@/features/notes/workspace/runtime'
import { NOTE_PANEL_ID, NoteTabs, tabId } from './NoteTabs'
import { NoteView, noteTitle, type Announce } from './NoteView'
import { RecentNotes } from './RecentNotes'
import '@/features/notes/notes.css'

const text = notesStrings

export type NotesRoute = { kind: 'list'; resume: boolean } | { kind: 'note'; path: VaultPath }

export interface NotesScreenProps {
  runtime: NotesRuntime
  route: NotesRoute
  noteHref: (path: VaultPath) => string
  listHref: string
  /** Shows a note, or the list of recent notes for null. */
  navigate: (path: VaultPath | null, options?: { replace?: boolean }) => void
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  announce: Announce
}

/** The notes area: the open notes as tabs over the note shown, or the recent notes. */
export function NotesScreen({
  runtime,
  route,
  noteHref,
  listHref,
  navigate,
  headingRef,
  apple,
  announce,
}: NotesScreenProps) {
  const { workspace } = runtime
  const snapshot = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)
  const [creating, setCreating] = useState(false)
  const [closing, setClosing] = useState<VaultPath | null>(null)
  const pane = useRef<HTMLDivElement>(null)
  const notePath = route.kind === 'note' ? route.path : null
  const resume = route.kind === 'list' && route.resume
  const current = useRef(notePath)

  useEffect(() => {
    current.current = notePath
  }, [notePath])

  // The route decides what is shown; the area opened without a note resumes the last one.
  useEffect(() => {
    if (notePath !== null) {
      workspace.show(notePath)
      return
    }
    const active = workspace.getSnapshot().active
    if (resume && active !== null) navigate(active, { replace: true })
    else workspace.show(null)
  }, [notePath, resume, workspace, navigate])

  // Leaving the notes area saves what is open.
  useEffect(
    () => () => {
      void workspace.flushAll()
    },
    [workspace],
  )

  useEffect(
    () =>
      workspace.onNotice((notice) => {
        if (notice.kind === 'followed') {
          announce(text.notices.followed(noteTitle(notice.to)), 'positive')
          if (current.current === notice.from) navigate(notice.to, { replace: true })
        } else if (notice.kind === 'closed-gone') {
          announce(text.notices.closedGone(noteTitle(notice.path)), 'negative')
          if (current.current === notice.path) {
            navigate(workspace.getSnapshot().active, { replace: true })
          }
        }
      }),
    [announce, navigate, workspace],
  )

  // Each note keeps its scroll position while the page lives.
  useLayoutEffect(() => {
    const element = pane.current
    if (element === null) return
    element.scrollTop = notePath === null ? 0 : (runtime.scroll.get(notePath) ?? 0)
  }, [notePath, runtime])

  const closeTab = useCallback(
    (path: VaultPath) => {
      void workspace.close(path).then(({ closed, next }) => {
        if (!closed) setClosing(path)
        else if (current.current === path) navigate(next)
      })
    },
    [navigate, workspace],
  )

  useEffect(() => {
    runtime.setCloseHandler(closeTab)
    return () => {
      runtime.setCloseHandler(null)
    }
  }, [closeTab, runtime])

  const create = () => {
    setCreating(true)
    workspace
      .createNote()
      .then(async (path) => {
        await workspace.prepare(path)
        return path
      })
      .then(
        (path) => {
          setCreating(false)
          runtime.requestFocus(path)
          navigate(path)
        },
        () => {
          setCreating(false)
          announce(text.createFailed, 'negative')
        },
      )
  }

  const selectedIndex = notePath === null ? -1 : snapshot.tabs.indexOf(notePath)
  const redirecting = resume && snapshot.active !== null

  return (
    <div className="notes">
      {snapshot.tabs.length > 0 ? (
        <NoteTabs
          workspace={workspace}
          current={notePath}
          noteHref={noteHref}
          listHref={listHref}
          onClose={closeTab}
        />
      ) : null}
      <div
        ref={pane}
        className="notes-pane"
        id={NOTE_PANEL_ID}
        role={selectedIndex === -1 ? undefined : 'tabpanel'}
        aria-labelledby={selectedIndex === -1 ? undefined : tabId(selectedIndex)}
        onScroll={(event) => {
          if (notePath !== null) runtime.scroll.set(notePath, event.currentTarget.scrollTop)
        }}
      >
        {notePath !== null ? (
          <NoteView
            key={notePath}
            runtime={runtime}
            path={notePath}
            headingRef={headingRef}
            apple={apple}
            open={(path) => {
              navigate(path)
            }}
            closeTab={closeTab}
            discarded={(next) => {
              navigate(next)
            }}
            announce={announce}
          />
        ) : redirecting ? null : (
          <RecentNotes
            headingRef={headingRef}
            noteHref={noteHref}
            creating={creating}
            onCreate={create}
          />
        )}
      </div>
      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(open) => {
          if (!open) setClosing(null)
        }}
        title={text.tabs.unsavedClose.title}
        description={text.tabs.unsavedClose.body}
        confirmLabel={text.tabs.unsavedClose.confirm}
        cancelLabel={text.tabs.unsavedClose.cancel}
        onConfirm={() => {
          const path = closing
          setClosing(null)
          if (path === null) return
          const next = workspace.discard(path)
          if (current.current === path) navigate(next)
        }}
      />
    </div>
  )
}
