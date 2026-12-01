import type { AnyExtension } from '@tiptap/core'
import { Dropcursor, Gapcursor, Placeholder, UndoRedo } from '@tiptap/extensions'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { NoteCodeBlock, NoteImage, NoteTaskItem, WikiLink } from '@/features/notes/markdown/nodes'
import { notesStrings } from '@/features/notes/strings'
import { attachmentDrops } from './attachments'
import { BulletTaskRule, TableCellRules, TaskToggle } from './blocks'
import { CodeBlockView } from './CodeBlockView'
import type { NoteEditorContext } from './context'
import { CodeHighlight } from './highlight'
import { NoteImageView } from './image-view'
import { FaithfulTextParsing } from './text-parsing'
import { linkSuggest, slashMenu } from './suggestions'
import { WikiLinkView, wikiLinkRules } from './wikilinks'

const text = notesStrings.editor

/**
 * Everything the note editor is made of. The schema is the codec's (noteSchemaExtensions), so a
 * document the codec reads always fits the editor and the other way round; on top of it come
 * only views (how nodes are drawn), keymaps, input and paste rules and decoration plugins, none
 * of which changes a document by itself.
 */
export function noteEditorExtensions(context: NoteEditorContext): AnyExtension[] {
  // The same node types, drawn by the editor's own views.
  const views = new Map<AnyExtension, AnyExtension>([
    [
      NoteCodeBlock,
      NoteCodeBlock.extend({ addNodeView: () => ReactNodeViewRenderer(CodeBlockView) }),
    ],
    [
      WikiLink,
      WikiLink.extend({
        addNodeView:
          () =>
          ({ node }) =>
            new WikiLinkView(node, context),
      }),
    ],
    [
      NoteImage,
      NoteImage.extend({
        addNodeView:
          () =>
          ({ node }) =>
            new NoteImageView(node, context),
      }),
    ],
    [
      NoteTaskItem,
      NoteTaskItem.configure({
        a11y: { checkboxLabel: (node, checked) => text.task(node.textContent, checked) },
      }),
    ],
  ])
  return [
    ...noteSchemaExtensions().map((extension) => views.get(extension) ?? extension),
    FaithfulTextParsing,
    UndoRedo,
    Placeholder.configure({
      placeholder: ({ node }) =>
        node.type.name === 'heading' ? text.emptyHeading : text.placeholder,
      showOnlyCurrent: true,
      includeChildren: false,
    }),
    Dropcursor.configure({ width: 2, class: 'note-dropcursor' }),
    Gapcursor,
    wikiLinkRules(context),
    TableCellRules,
    TaskToggle,
    BulletTaskRule,
    CodeHighlight,
    attachmentDrops(context),
    slashMenu(context),
    linkSuggest(context),
  ]
}
