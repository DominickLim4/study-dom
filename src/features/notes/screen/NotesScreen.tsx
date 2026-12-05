import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { X } from 'lucide-react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import type { VaultPath } from '@/platform/types'
import { ConfirmDialog, Dialog, DialogContent, IconButton } from '@/ui'
import { pathKey } from '@/vault'
import { BacklinksPanel } from '@/features/notes/backlinks/BacklinksPanel'
import type { FileActions } from '@/features/notes/files/actions'
import { isWithin } from '@/features/notes/files/tree-model'
import { notesStrings } from '@/features/notes/strings'
import { BACKLINKS_WIDTH, type NotesRuntime } from '@/features/notes/workspace/runtime'
import { DEFAULT_GROUP } from '@/features/notes/workspace/workspace'
import { FileView } from './FileView'
import { NoteTabs, panelId, tabId } from './NoteTabs'
import { NoteView, noteTitle, type Announce } from './NoteView'
import { NotesEntry } from './NotesEntry'
import { TrashView } from './TrashView'
import '@/features/notes/notes.css'

const text = notesStrings

export type NotesRoute =
  | { kind: 'list'; resume: boolean }
  | { kind: 'note'; path: VaultPath }
  | { kind: 'trash' }
  | { kind: 'file'; path: VaultPath }

/**
 * At this width of the notes area or less, the backlinks open as a sheet over the note instead
 * of a squeezed column (the area a 1100px window leaves beside the sidebar).
 */
const NARROW_WIDTH = 866

/** Whether the element is at most `width` wide; a hidden element (width 0) keeps the last answer. */
function useNarrow(ref: RefObject<HTMLElement | null>, width: number): boolean {
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    const measure = () => {
      const current = element.getBoundingClientRect().width
      if (current > 0) setNarrow(current <= width)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [ref, width])
  return narrow
}

export interface NotesScreenProps {
  runtime: NotesRuntime
  route: NotesRoute
  /** The group of tabs this view shows; views side by side each have their own. */
  group?: string
  /** The route names a note that is open in another group, which keeps it: show it there. */
  onElsewhere?: (path: VaultPath, group: string) => void
  /** Opens a note beside this view (the tab menu, a link clicked with the modifier). */
  openBeside?: (path: VaultPath) => void
  /** Controls at the end of the tab strip, which is then always shown. */
  tabbarEnd?: ReactNode
  noteHref: (path: VaultPath) => string
  listHref: string
  /** Shows a note, or the list of recent notes for null. */
  navigate: (path: VaultPath | null, options?: { replace?: boolean }) => void
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  announce: Announce
  files: FileActions
}

/** The notes area: the open notes as tabs over the note shown, or the recent notes. */
export function NotesScreen({
  runtime,
  route,
  group = DEFAULT_GROUP,
  onElsewhere,
  openBeside,
  tabbarEnd,
  noteHref,
  listHref,
  navigate,
  headingRef,
  apple,
  announce,
  files,
}: NotesScreenProps) {
  const { workspace } = runtime
  const snapshot = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)
  const panels = useSyncExternalStore(runtime.panels.subscribe, runtime.panels.getSnapshot)
  const rootRef = useRef<HTMLDivElement>(null)
  const phone = useNarrow(rootRef, NARROW_WIDTH)
  const ids = useId()
  const tabs = snapshot.groups.get(group) ?? { tabs: [], active: null }
  const [sheetOpen, setSheetOpen] = useState(false)
  const lastWidth = useRef<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [closing, setClosing] = useState<VaultPath | null>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  const notePath = route.kind === 'note' ? route.path : null
  const resume = route.kind === 'list' && route.resume
  const current = useRef(notePath)

  useEffect(() => {
    current.current = notePath
  }, [notePath])

  // The route decides what is shown; the area opened without a note resumes the last one. A note
  // another group has open stays there (one group per note): the app shows it where it is.
  useEffect(() => {
    if (notePath !== null) {
      const owner = workspace.openIn(group, notePath).group
      if (owner !== group) onElsewhere?.(notePath, owner)
      return
    }
    const active = workspace.group(group).active
    if (resume && active !== null) navigate(active, { replace: true })
    else workspace.openIn(group, null)
  }, [notePath, resume, workspace, navigate, group, onElsewhere])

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
        const shown = current.current
        if (notice.kind === 'moved') {
          if (shown !== null && isWithin(shown, notice.from)) {
            const to =
              pathKey(shown) === pathKey(notice.from)
                ? notice.to
                : `${notice.to}${shown.slice(notice.from.length)}`
            navigate(to, { replace: true })
          }
        } else if (notice.kind === 'closed') {
          if (shown !== null && notice.paths.includes(shown)) {
            navigate(workspace.group(group).active, { replace: true })
          }
        } else if (notice.kind === 'followed') {
          announce(text.notices.followed(noteTitle(notice.to)), 'positive')
          if (current.current === notice.from) navigate(notice.to, { replace: true })
        } else if (notice.kind === 'closed-gone') {
          announce(text.notices.closedGone(noteTitle(notice.path)), 'negative')
          if (current.current === notice.path) {
            navigate(workspace.group(group).active, { replace: true })
          }
        }
      }),
    [announce, navigate, workspace, group],
  )

  // Each note keeps its scroll position while the page lives.
  useLayoutEffect(() => {
    const element = paneRef.current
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
    [navigate, workspace, setClosing],
  )

  useEffect(() => runtime.setCloseHandler(group, closeTab), [closeTab, runtime, group])

  const create = (dir?: VaultPath) => {
    setCreating(true)
    workspace
      .createNote(dir)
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

  const selectedIndex = notePath === null ? -1 : tabs.tabs.indexOf(notePath)
  const redirecting = resume && tabs.active !== null
  // A note held by another group is never edited here too: the app shows it in its own place.
  const elsewhere =
    notePath !== null && selectedIndex === -1 && workspace.groupOf(notePath) !== null
  const toggleBacklinks = () => {
    if (phone) setSheetOpen((open) => !open)
    else runtime.panels.toggleBacklinks()
  }
  const createLinked = (target: string) => {
    if (notePath === null) return
    workspace.createLinkedNote(target, notePath).then(
      (created) => {
        announce(text.notices.linkCreated(noteTitle(created)), 'positive')
        runtime.requestFocus(created)
        setSheetOpen(false)
        navigate(created)
      },
      () => {
        announce(text.notices.linkCreateFailed, 'negative')
      },
    )
  }
  const openFromBacklinks = (path: VaultPath) => {
    setSheetOpen(false)
    navigate(path)
  }

  let content
  if (elsewhere) {
    content = null
  } else if (notePath !== null) {
    content = (
      <NoteView
        key={notePath}
        runtime={runtime}
        path={notePath}
        headingRef={headingRef}
        apple={apple}
        open={(path, options) => {
          if (options?.beside === true && openBeside !== undefined) openBeside(path)
          else navigate(path)
        }}
        closeTab={closeTab}
        discarded={(next) => {
          navigate(next)
        }}
        announce={announce}
        files={files}
        backlinksOpen={phone ? sheetOpen : panels.backlinksOpen}
        onToggleBacklinks={toggleBacklinks}
      />
    )
  } else if (route.kind === 'trash') {
    content = <TrashView fs={runtime.fs} actions={files} headingRef={headingRef} />
  } else if (route.kind === 'file') {
    content = (
      <FileView key={route.path} runtime={runtime} path={route.path} headingRef={headingRef} />
    )
  } else if (!redirecting) {
    content = (
      <NotesEntry
        headingRef={headingRef}
        noteHref={noteHref}
        creating={creating}
        onCreate={create}
        fs={runtime.fs}
        files={files}
        onDaily={() => {
          void files.openDaily()
        }}
      />
    )
  } else content = null

  const pane = (
    <div
      ref={paneRef}
      className="notes-pane"
      id={panelId(ids)}
      role={selectedIndex === -1 ? undefined : 'tabpanel'}
      aria-labelledby={selectedIndex === -1 ? undefined : tabId(ids, selectedIndex)}
      onScroll={(event) => {
        if (notePath !== null) runtime.scroll.set(notePath, event.currentTarget.scrollTop)
      }}
    >
      {content}
    </div>
  )
  const sidePath = panels.backlinksOpen && !phone ? notePath : null

  return (
    <div className="notes" ref={rootRef}>
      {tabs.tabs.length > 0 || tabbarEnd !== undefined ? (
        <NoteTabs
          workspace={workspace}
          group={group}
          idPrefix={ids}
          current={notePath}
          noteHref={noteHref}
          listHref={listHref}
          onClose={closeTab}
          {...(openBeside === undefined ? {} : { onOpenBeside: openBeside })}
          onAdopt={(path, index) => {
            workspace.moveTab(path, group, index)
            navigate(path)
          }}
          end={tabbarEnd}
          types={runtime.types}
        />
      ) : null}
      {/* One group always, so showing the backlinks never remounts the note's editor. */}
      <Group
        className="notes-split"
        orientation="horizontal"
        onLayoutChanged={(_layout, meta) => {
          if (meta.isUserInteraction && lastWidth.current !== null) {
            runtime.panels.setBacklinksWidth(lastWidth.current)
          }
        }}
      >
        <Panel className="notes-split-main" minSize="320px">
          {pane}
        </Panel>
        {sidePath !== null ? (
          <>
            <Separator className="notes-separator" aria-label={text.backlinks.resize} />
            <Panel
              className="notes-split-side"
              defaultSize={`${String(panels.backlinksWidth)}px`}
              minSize={`${String(BACKLINKS_WIDTH.min)}px`}
              maxSize={`${String(BACKLINKS_WIDTH.max)}px`}
              groupResizeBehavior="preserve-pixel-size"
              onResize={(size) => {
                lastWidth.current = size.inPixels
              }}
            >
              <BacklinksPanel
                path={sidePath}
                noteHref={noteHref}
                onOpen={openFromBacklinks}
                onCreate={createLinked}
                actions={
                  <IconButton
                    label={text.backlinks.hide}
                    icon={<X />}
                    onClick={() => {
                      runtime.panels.setBacklinksOpen(false)
                    }}
                  />
                }
              />
            </Panel>
          </>
        ) : null}
      </Group>
      {phone && notePath !== null ? (
        <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
          <DialogContent
            title={text.backlinks.sheetTitle}
            hideTitle
            variant="sheet"
            className="backlinks-sheet"
          >
            <BacklinksPanel
              path={notePath}
              noteHref={noteHref}
              onOpen={openFromBacklinks}
              onCreate={createLinked}
            />
          </DialogContent>
        </Dialog>
      ) : null}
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
