import type { Editor, JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { isVaultFsError, type VaultPath } from '@/platform/types'
import { lessonImageUrls, type ImageUrls } from '@/session/image-urls'
import { pathKey, readNote } from '@/vault'
import { loadFace, Notice } from '@/ui'
import { docFromBody } from '@/features/notes/buffer/note-buffer'
import type { NoteEditorContext } from '@/features/notes/editor/context'
import { noteEditorExtensions } from '@/features/notes/editor/extensions'
import { noteFacesOf } from '@/features/notes/faces'
import { notesStrings } from '@/features/notes/strings'
import type { NotesRuntime } from '@/features/notes/workspace/runtime'
import {
  annotatedText,
  annotationLayer,
  refreshAnnotations,
  type ReaderAnnotations,
} from './annotations'

const text = notesStrings.reader

export interface NoteReaderProps {
  runtime: NotesRuntime
  path: VaultPath
  /** The accessible name of the text ("Texto da aula Busca em largura"). */
  label: string
  /** Opens a note a link points to, or beside this view with `beside`. */
  open: (path: VaultPath, options?: { beside?: boolean }) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** ⌘ instead of Ctrl in shortcut hints. */
  apple: boolean
  /**
   * A lesson's: the images of courses' assets/ folders, read with the course's checks (as the
   * writer reads them); any other image is read as in a note.
   */
  courseImages?: ImageUrls
  /** The editor instance, whenever a new one is made (for tests). */
  onEditor?: (editor: Editor | null) => void
  /**
   * Annotations drawn over the text (a lesson's highlighter), told what is selected and pointed
   * at. Only drawn: the note's text and file never change.
   */
  annotations?: ReaderAnnotations
}

type ReadState =
  | { status: 'loading'; path: VaultPath }
  | { status: 'failed'; path: VaultPath; code: 'not-found' | 'unreadable' }
  | {
      status: 'ready'
      path: VaultPath
      doc: JSONContent
      body: string
      frontmatter: string | null
      /** Bumped on every read, so a changed file gets a new editor. */
      revision: number
    }

function within(path: VaultPath, changed: VaultPath): boolean {
  if (changed === '') return true
  const key = pathKey(path)
  const target = pathKey(changed)
  return key === target || key.startsWith(`${target}/`)
}

/**
 * Reads a note from its file, again whenever the file changes (an edit saved in another pane or
 * tab, a sync). Only reads: nothing here writes to the vault.
 */
function useNoteFile(runtime: NotesRuntime, path: VaultPath): ReadState {
  const [state, setState] = useState<ReadState>({ status: 'loading', path })
  useEffect(() => {
    let alive = true
    let revision = 0
    const read = () => {
      readNote(runtime.fs, path).then(
        (note) => {
          if (!alive) return
          revision++
          setState({
            status: 'ready',
            path,
            doc: docFromBody(note.body),
            body: note.body,
            frontmatter: note.frontmatterRaw,
            revision,
          })
        },
        (error: unknown) => {
          if (!alive) return
          setState({
            status: 'failed',
            path,
            code: isVaultFsError(error, 'not-found') ? 'not-found' : 'unreadable',
          })
        },
      )
    }
    read()
    const stop = runtime.fs.watch((paths) => {
      if (paths.some((changed) => within(path, changed))) read()
    })
    return () => {
      alive = false
      stop()
    }
  }, [path, runtime])
  return state.path === path ? state : { status: 'loading', path }
}

/**
 * A note shown to be read: the notes' own editor and codec, not editable, with the app's blocks
 * (activities) drawn and code blocks that run. Nothing it shows is handed back to be saved, and a
 * link to a note that does not exist only says so: reading never writes.
 */
export function NoteReader({
  runtime,
  path,
  label,
  open,
  announce,
  apple,
  courseImages,
  onEditor,
  annotations,
}: NoteReaderProps) {
  const state = useNoteFile(runtime, path)
  const faces = useMemo(
    () => noteFacesOf(state.status === 'ready' ? state.frontmatter : null),
    [state],
  )
  useEffect(() => {
    if (faces.title !== null) void loadFace(faces.title)
    if (faces.text !== null) void loadFace(faces.text)
  }, [faces.title, faces.text])

  if (state.status === 'loading') {
    return (
      <div className="note-reader" aria-busy="true">
        <p className="ui-visually-hidden" role="status">
          {text.loading}
        </p>
        <div className="note-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
    )
  }
  if (state.status === 'failed') {
    return (
      <div className="note-reader">
        <Notice tone="negative" role="alert">
          {state.code === 'not-found' ? text.notFound : text.unreadable}
        </Notice>
      </div>
    )
  }
  return (
    <div
      className="note-reader"
      data-title-face={faces.title ?? undefined}
      data-text-face={faces.text ?? undefined}
    >
      <ReadOnlyText
        key={state.revision}
        runtime={runtime}
        path={path}
        doc={state.doc}
        body={state.body}
        label={label}
        open={open}
        announce={announce}
        apple={apple}
        {...(courseImages === undefined ? {} : { courseImages })}
        {...(onEditor === undefined ? {} : { onEditor })}
        {...(annotations === undefined ? {} : { annotations })}
      />
    </div>
  )
}

function ReadOnlyText({
  runtime,
  path,
  doc,
  body,
  label,
  open,
  announce,
  apple,
  courseImages,
  onEditor,
  annotations,
}: Omit<NoteReaderProps, 'onEditor'> & {
  doc: JSONContent
  body: string
  onEditor?: (editor: Editor | null) => void
}) {
  const [failed, setFailed] = useState(false)
  // What the annotations' plugin reads at each event: the latest annotations given.
  const annotated = annotations !== undefined
  const images = useMemo(
    () =>
      courseImages === undefined ? runtime.images : lessonImageUrls(courseImages, runtime.images),
    [courseImages, runtime.images],
  )
  const context = useMemo<NoteEditorContext>(
    () => ({
      path: () => path,
      links: {
        resolve: (target, from) => runtime.links.resolve(target, from),
        suggest: () => [],
        subscribe: (listener) => runtime.links.subscribe(listener),
        whenLoaded: () => runtime.links.whenLoaded(),
      },
      openNote: open,
      // Reading never creates a note a link names: it says the note is not there.
      createLinkedNote: (target) => {
        announce(text.missingLink(target), 'negative')
      },
      images,
      addAttachment: () => Promise.reject(new Error(text.noAttachments)),
      linkTextFor: (target, from) => runtime.links.linkTextFor(target, from),
      announce,
      apple,
      ...(runtime.embeds === null ? {} : { embeds: runtime.embeds }),
      ...(runtime.blocks === null ? {} : { blocks: runtime.blocks }),
    }),
    [announce, apple, images, open, path, runtime],
  )
  const layer = useMemo(() => {
    if (!annotated) return null
    const rendered = context.blocks ?? {}
    // An activity's source is drawn as its component: never part of the text as read.
    const skip = (node: ProseMirrorNode) => {
      const language: unknown = node.attrs['language']
      return (
        node.type.name === 'codeBlock' &&
        typeof language === 'string' &&
        Object.hasOwn(rendered, language)
      )
    }
    return annotationLayer(skip)
  }, [annotated, context])
  const extensions = useMemo(
    () =>
      layer === null
        ? noteEditorExtensions(context)
        : [...noteEditorExtensions(context), layer.extension],
    [context, layer],
  )
  const editor = useEditor(
    {
      extensions,
      content: doc,
      enableContentCheck: true,
      editable: false,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      autofocus: false,
      editorProps: {
        attributes: {
          class: 'note-prose',
          role: 'document',
          'aria-label': label,
        },
      },
      onContentError: ({ editor: broken }) => {
        broken.setEditable(false, false)
        setFailed(true)
      },
    },
    [doc, extensions],
  )

  useLayoutEffect(() => {
    layer?.update(annotations ?? null)
  })
  // A new editor (a new reading of the file) tells its text as read, for placing the marks.
  const onText = annotations?.onText
  useLayoutEffect(() => {
    if (editor.isDestroyed || onText === undefined) return
    onText(annotatedText(editor.view))
  }, [editor, onText])
  const runs = annotations?.runs
  const handles = annotations?.handles
  useLayoutEffect(() => {
    if (editor.isDestroyed || layer === null) return
    refreshAnnotations(editor.view)
  }, [editor, handles, layer, runs])

  useEffect(() => {
    onEditor?.(editor)
    return () => {
      onEditor?.(null)
    }
  }, [editor, onEditor])

  if (failed) {
    return (
      <div className="note-readonly">
        <p className="note-readonly-notice" role="status">
          {text.contentError}
        </p>
        <pre className="note-readonly-source" tabIndex={0} aria-label={label}>
          {body}
        </pre>
      </div>
    )
  }
  return <EditorContent editor={editor} className="note-reader-text" />
}
