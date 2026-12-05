import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { VaultPath } from '@/platform/types'
import { lessonImageUrls, type ImageUrls } from '@/session/image-urls'
import { Button, IconButton, Notice } from '@/ui'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import { imageAlias } from '@/features/notes/editor/attachments'
import { AttachmentRefusal, type NoteEditorContext } from '@/features/notes/editor/context'
import { NoteEditor } from '@/features/notes/editor/NoteEditor'
import { noteFacesOf } from '@/features/notes/faces'
import { ConflictBanner, ConflictComparison } from '@/features/notes/screen/ConflictBanner'
import { MissingBanner } from '@/features/notes/screen/MissingBanner'
import { noteTitle } from '@/features/notes/screen/NoteView'
import { SaveStatus } from '@/features/notes/screen/SaveStatus'
import { notesStrings } from '@/features/notes/strings'
import type { NotesRuntime } from '@/features/notes/workspace/runtime'
import { ImageDialog } from './ImageDialog'
import { writerStrings } from './strings'
import { WriterToolbar, type WriterControls } from './WriterToolbar'
import './writer.css'

const text = writerStrings

const isGone = (editor: Editor): boolean => editor.isDestroyed

export type { WriterControls } from './WriterToolbar'

/** Where the images a writer stores go, and how they are drawn (a course's lesson keeps its own). */
export interface WriterAttachments {
  /**
   * Stores `file` for the note at `from`; resolves its vault path, or rejects with an
   * AttachmentRefusal whose message says why, in plain words.
   */
  store: (file: File, from: VaultPath) => Promise<VaultPath>
  /** The link text the note writes for a stored file ('./assets/x.png'). */
  linkText: (path: VaultPath, from: VaultPath) => string
  /**
   * The images of courses' assets/ folders the text shows, read with the course's checks (as the
   * reader reads them); any other image is read as in a note.
   */
  images: ImageUrls
}

export interface NoteWriterProps {
  runtime: NotesRuntime
  path: VaultPath
  /** The text's name for the editor ("Texto da nota …" is built from it). */
  title: string
  apple: boolean
  /** Opens a note a link points to, here or beside. */
  open: (path: VaultPath, options?: { beside?: boolean }) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** Above the toolbar: the page's own panel, given the save state to show in it. */
  head?: (parts: { status: ReactNode }) => ReactNode
  attachments?: WriterAttachments
  /** Tools the page adds to the toolbar (an activity). */
  tools?: (controls: WriterControls) => ReactNode
  onEditor?: (editor: Editor | null) => void
}

/**
 * A note written in a page of its own, blog style: the page's panel, a fixed toolbar that stays at
 * the top while the text scrolls, and the notes' editor on the note's buffer: the same save
 * pipeline as a tab (saved as you type, on leaving, when the page hides; a device copy until
 * then; conflicts and a missing file kept for a decision). The buffer is opened outside the tabs
 * (attach) and saved when the writer goes; text that cannot be saved stays open in a tab.
 */
export function NoteWriter(props: NoteWriterProps) {
  const { runtime, path } = props
  const [owner] = useState(() => ({}))
  const { workspace } = runtime
  useEffect(() => {
    const release = workspace.attach(path, owner)
    return () => {
      void release()
    }
  }, [owner, path, workspace])
  const snapshot = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)
  const entry = snapshot.entries.get(path)

  if (entry === undefined || entry.kind === 'loading') {
    return (
      <div className="note-writer" aria-busy="true">
        {props.head?.({
          status: (
            <p className="note-status" data-tone="busy">
              {text.loading}
            </p>
          ),
        })}
        <div className="note-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    )
  }
  if (entry.kind === 'failed') {
    return (
      <div className="note-writer">
        {props.head?.({ status: null })}
        <Notice tone="negative" role="alert">
          {entry.code === 'not-found' ? text.notFound : text.unreadable}
        </Notice>
      </div>
    )
  }
  // One editor per note: shown in another pane (a notes tab, another writer), it is written there.
  const writer = workspace.writerOf(path)
  if (writer !== null && writer !== owner) {
    return (
      <div className="note-writer">
        {props.head?.({ status: <SaveStatus view={entry.buffer.getView()} /> })}
        <Notice tone="neutral">{text.elsewhere}</Notice>
      </div>
    )
  }
  return <OpenWriter {...props} buffer={entry.buffer} />
}

function OpenWriter({
  runtime,
  buffer,
  title,
  apple,
  open,
  announce,
  head,
  attachments,
  tools,
  onEditor,
}: NoteWriterProps & { buffer: NoteBuffer }) {
  const view = useSyncExternalStore(buffer.subscribe, buffer.getView)
  const faces = useMemo(() => noteFacesOf(view.frontmatter), [view.frontmatter])
  const bar = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  // A refusal or failure of something done in the text (an image dropped), beside the toolbar.
  const [notice, setNotice] = useState<string | null>(null)
  const [imageDialog, setImageDialog] = useState<null | {
    mode: 'insert' | 'describe'
    alt: string
  }>(null)

  const store = useCallback(
    (file: File): Promise<VaultPath> =>
      attachments === undefined
        ? runtime.storeAttachment(file)
        : attachments.store(file, buffer.path),
    [attachments, buffer, runtime],
  )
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
            announce(notesStrings.notices.linkCreated(noteTitle(created)), 'positive')
            open(created, { beside: true })
          },
          () => {
            announce(notesStrings.notices.linkCreateFailed, 'negative')
          },
        )
      },
      images:
        attachments === undefined
          ? runtime.images
          : lessonImageUrls(attachments.images, runtime.images),
      addAttachment: store,
      linkTextFor: (target, from) =>
        attachments === undefined
          ? runtime.links.linkTextFor(target, from)
          : attachments.linkText(target, from),
      // What fails in the text is said beside the toolbar too, where the person is looking.
      announce: (message, tone) => {
        announce(message, tone)
        if (tone === 'negative') setNotice(message)
      },
      apple,
      ...(runtime.embeds === null ? {} : { embeds: runtime.embeds }),
      ...(runtime.createDrawing === null ? {} : { createDrawing: runtime.createDrawing }),
      ...(runtime.blocks === null ? {} : { blocks: runtime.blocks }),
    }),
    [announce, apple, attachments, buffer, open, runtime, store],
  )

  const handleEditor = useCallback(
    (created: Editor | null) => {
      setEditor(created)
      onEditor?.(created)
    },
    [onEditor],
  )

  // A block from a form goes after the top-level block the caret is in (an empty paragraph is
  // replaced): an activity inside a list or a quote would not count. The caret lands in a
  // paragraph after it, so the block shows drawn, not as its source.
  const insertBlock = useCallback(
    (language: string, source: string) => {
      if (editor === null || editor.isDestroyed) return
      const { $from } = editor.state.selection
      const block = {
        type: 'codeBlock',
        attrs: { language },
        content: source === '' ? [] : [{ type: 'text', text: source }],
      }
      const content = [block, { type: 'paragraph' }]
      const top = $from.depth >= 1 ? $from.node(1) : null
      const range =
        top === null
          ? editor.state.doc.content.size
          : top.type.name === 'paragraph' && top.content.size === 0
            ? { from: $from.before(1), to: $from.after(1) }
            : $from.after(1)
      editor.chain().focus().insertContentAt(range, content).run()
    },
    [editor],
  )

  const insertImage = async (file: File, alt: string): Promise<string | null> => {
    if (editor === null || editor.isDestroyed) return text.imageFailed
    // An image chosen here gets a line of its own, after the text the caret is in (an empty line
    // takes it as it is); one dropped or pasted goes where it lands.
    const { $from } = editor.state.selection
    const ownLine = $from.parent.isTextblock && $from.parent.content.size > 0
    const at = ownLine ? $from.after() : $from.pos
    let path: VaultPath
    try {
      path = await store(file)
    } catch (error) {
      return error instanceof AttachmentRefusal ? error.message : text.imageFailed
    }
    // Read through a function: the editor may have gone during the await.
    if (isGone(editor)) return null
    const target = context.linkTextFor(path, buffer.path)
    const embed = {
      type: 'wikiLink',
      attrs: { target, heading: null, alias: imageAlias(alt), embed: true },
    }
    const position = Math.min(at, editor.state.doc.content.size)
    editor
      .chain()
      .focus()
      .insertContentAt(position, ownLine ? { type: 'paragraph', content: [embed] } : embed)
      .run()
    announce(text.imageInserted, 'positive')
    setNotice(null)
    return null
  }

  const describeImage = (alt: string) => {
    if (editor === null || editor.isDestroyed) return
    const { selection } = editor.state
    if (!(selection instanceof NodeSelection)) return
    const { node, from } = selection
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(from, undefined, {
        ...node.attrs,
        alias: imageAlias(alt),
      }),
    )
    editor.commands.focus()
  }

  // A conflict or a missing file waits for the person; the text stays editable meanwhile.
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [comparingWanted, setComparing] = useState(false)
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
  const subscribeEdits = useCallback(
    (listener: () => void) => {
      if (editor === null) return () => undefined
      editor.on('update', listener)
      return () => {
        editor.off('update', listener)
      }
    },
    [editor],
  )
  const mine = useCallback(() => buffer.mine(), [buffer])
  const status = view.status
  const comparing = comparingWanted && status.kind === 'conflict'
  let banner: ReactNode = null
  if (status.kind === 'conflict') {
    banner = (
      <ConflictBanner
        unsaved={view.unsaved}
        busy={busy}
        failure={failure}
        comparing={comparing}
        onCompare={setComparing}
        onKeepMine={() => {
          act(() => buffer.keepMine(), notesStrings.conflict.copyFailed)
        }}
        onTakeTheirs={() => {
          act(() => buffer.takeTheirs(), notesStrings.conflict.copyFailed)
        }}
        onKeepBoth={() => {
          act(async () => {
            const copy = await buffer.keepBoth()
            if (copy === null) return
            announce(notesStrings.notices.copyOpened(noteTitle(copy.path)), 'positive')
          }, notesStrings.conflict.copyFailed)
        }}
      />
    )
  } else if (status.kind === 'missing' && view.unsaved) {
    banner = (
      <MissingBanner
        busy={busy}
        failure={failure}
        onSaveCopy={() => {
          act(async () => {
            const copy = await buffer.saveCopy()
            if (copy === null) return
            announce(notesStrings.notices.copyOpened(noteTitle(copy.path)), 'positive')
            open(copy.path)
          }, notesStrings.missing.copyFailed)
        }}
        onDiscard={() => {
          buffer.discard()
        }}
      />
    )
  }

  return (
    <div
      className="note-writer"
      data-title-face={faces.title ?? undefined}
      data-text-face={faces.text ?? undefined}
    >
      {head?.({ status: <SaveStatus view={view} /> })}
      <div ref={bar} className="note-writer-bar">
        {editor === null ? (
          <div className="note-writer-toolbar" aria-hidden="true" />
        ) : (
          <WriterToolbar
            editor={editor}
            apple={apple}
            insertBlock={insertBlock}
            {...(tools === undefined ? {} : { tools })}
            onImage={(describing) => {
              const selection = editor.state.selection
              const alt =
                describing && selection instanceof NodeSelection
                  ? ((selection.node.attrs['alias'] as string | null) ?? '')
                  : ''
              setImageDialog({ mode: describing ? 'describe' : 'insert', alt })
            }}
          />
        )}
        {notice === null ? null : (
          <div className="note-writer-notice" role="alert">
            <p>{notice}</p>
            <IconButton
              label={text.dismiss}
              icon={<X />}
              onClick={() => {
                setNotice(null)
              }}
            />
          </div>
        )}
      </div>
      {banner === null ? null : <div className="note-writer-banner">{banner}</div>}
      {status.kind === 'error' ? (
        <Notice
          tone="negative"
          role="alert"
          title={notesStrings.errors.title}
          action={
            <Button
              size="sm"
              onClick={() => {
                void buffer.flush()
              }}
            >
              {notesStrings.errors.retry}
            </Button>
          }
        >
          {notesStrings.errors.body(status.code)} {notesStrings.errors.kept}
        </Notice>
      ) : null}
      {status.kind === 'conflict' && comparing ? (
        <ConflictComparison mine={mine} theirs={status.theirs} subscribe={subscribeEdits} />
      ) : null}
      <div className="note-writer-text">
        <NoteEditor
          buffer={buffer}
          context={context}
          title={title}
          onEditor={handleEditor}
          selectionBar={false}
          toolbar={bar}
        />
      </div>
      <ImageDialog
        open={imageDialog !== null}
        onOpenChange={(next) => {
          if (!next) {
            setImageDialog(null)
            editor?.commands.focus()
          }
        }}
        mode={imageDialog?.mode ?? 'insert'}
        initialAlt={imageDialog?.alt ?? ''}
        onInsert={insertImage}
        onDescribe={describeImage}
      />
    </div>
  )
}
