import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { VaultPath } from '@/platform/types'
import { lessonAlias } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import { AttachmentRefusal, type NoteEditorContext } from './context'

const text = notesStrings

type PlaceholderAction = { add: { id: object; pos: number } } | { remove: { id: object } }

const uploadsKey = new PluginKey<DecorationSet>('noteUploads')

function placeholderAt(state: EditorState, id: object): number | null {
  const set = uploadsKey.getState(state)
  const found = set?.find(undefined, undefined, (spec: { id?: unknown }) => spec.id === id)
  return found?.[0]?.from ?? null
}

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((file) => file.type.startsWith('image/'))
}

function baseName(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * A description as an image link's alias holds it (`![[path|alias]]`): one line, without '[', ']'
 * or '|', which would end the link early, so the codec would save it as plain text and the image
 * would be gone after a reload. Null for no description.
 */
export function imageAlias(alt: string | null | undefined): string | null {
  const alias = lessonAlias(alt ?? '')
  return alias === '' ? null : alias
}

/**
 * Stores `files` in the vault (attachments/) and inserts `![[name]]` for each at `pos`, where a
 * placeholder holds the spot while the file is written.
 */
export function storeAndInsert(
  view: EditorView,
  context: NoteEditorContext,
  files: File[],
  pos: number,
  /** The description of the image (its alias, shown as the image's alt text). */
  alt?: string,
): Promise<boolean> {
  const stored: Promise<boolean>[] = []
  for (const file of files) {
    const id = {}
    view.dispatch(
      view.state.tr.setMeta(uploadsKey, { add: { id, pos } } satisfies PlaceholderAction),
    )
    const done = context.addAttachment(file).then(
      (path) => {
        context.announce(text.notices.imageStored(baseName(path)))
        if (view.isDestroyed) return true
        const at = placeholderAt(view.state, id)
        const type = view.state.schema.nodes['wikiLink']
        const tr = view.state.tr.setMeta(uploadsKey, { remove: { id } } satisfies PlaceholderAction)
        if (at !== null && type !== undefined) {
          const target = context.linkTextFor(path, context.path())
          tr.insert(at, type.create({ target, heading: null, alias: imageAlias(alt), embed: true }))
        }
        view.dispatch(tr)
        return true
      },
      (error: unknown) => {
        context.announce(
          error instanceof AttachmentRefusal ? error.message : text.notices.imageFailed,
          'negative',
        )
        if (!view.isDestroyed) {
          view.dispatch(
            view.state.tr.setMeta(uploadsKey, { remove: { id } } satisfies PlaceholderAction),
          )
        }
        return false
      },
    )
    stored.push(done)
  }
  return Promise.all(stored).then((results) => results.every(Boolean))
}

/**
 * Pasting or dropping an image stores it in the vault and inserts `![[name]]`, which renaming
 * keeps up to date, rather than `![](path)`.
 */
export function attachmentDrops(context: NoteEditorContext) {
  return Extension.create({
    name: 'noteAttachmentDrops',
    addProseMirrorPlugins() {
      return [
        new Plugin<DecorationSet>({
          key: uploadsKey,
          state: {
            init: () => DecorationSet.empty,
            apply(tr, set) {
              let next = set.map(tr.mapping, tr.doc)
              const action = tr.getMeta(uploadsKey) as PlaceholderAction | undefined
              if (action !== undefined && 'add' in action) {
                const widget = document.createElement('span')
                widget.className = 'note-upload'
                widget.textContent = text.editor.uploading
                next = next.add(tr.doc, [
                  Decoration.widget(action.add.pos, widget, { id: action.add.id }),
                ])
              } else if (action !== undefined && 'remove' in action) {
                next = next.remove(
                  next.find(
                    undefined,
                    undefined,
                    (spec: { id?: unknown }) => spec.id === action.remove.id,
                  ),
                )
              }
              return next
            },
          },
          props: {
            decorations: (state) => uploadsKey.getState(state),
            handlePaste(view, event) {
              const files = imageFiles(event.clipboardData?.files)
              if (files.length === 0 || !view.editable) return false
              event.preventDefault()
              void storeAndInsert(view, context, files, view.state.selection.from)
              return true
            },
            handleDrop(view, event, _slice, moved) {
              if (moved || !view.editable) return false
              const files = imageFiles(event.dataTransfer?.files)
              if (files.length === 0) return false
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
              event.preventDefault()
              void storeAndInsert(view, context, files, at?.pos ?? view.state.selection.from)
              return true
            },
          },
        }),
      ]
    },
  })
}
