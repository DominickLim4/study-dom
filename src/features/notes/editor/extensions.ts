import type { AnyExtension } from '@tiptap/core'
import type { ViewMutationRecord } from '@tiptap/pm/view'
import { createElement } from 'react'
import { Dropcursor, Gapcursor, Placeholder, UndoRedo } from '@tiptap/extensions'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { NoteCodeBlock, NoteImage, NoteTaskItem, WikiLink } from '@/features/notes/markdown/nodes'
import { notesStrings } from '@/features/notes/strings'
import { attachmentDrops } from './attachments'
import { BulletTaskRule, TableCellRules, TaskToggle } from './blocks'
import { CodeBlockView } from './CodeBlockView'
import { FENCED_RENDER_ATTRIBUTE } from './fenced'
import type { NoteEditorContext } from './context'
import { CodeHighlight } from './highlight'
import { NoteImageView } from './image-view'
import { markdownPaste, type MarkdownPasteState } from './markdown-paste'
import { FaithfulTextParsing } from './text-parsing'
import { linkSuggest, slashMenu } from './suggestions'
import { WikiLinkView, wikiLinkRules } from './wikilinks'

const text = notesStrings.editor

const RENDERED = `[${FENCED_RENDER_ATTRIBUTE}]`
const CONTENT = '[data-node-view-content-react]'

function elementOf(target: EventTarget | Node | null): Element | null {
  if (target instanceof Element) return target
  return target instanceof Node ? target.parentElement : null
}

/**
 * Tiptap's own rules for a node view's events, plus one: whatever happens inside a part drawn by
 * a registered component (an activity) belongs to that component, never to the editor, so typing,
 * clicking or selecting there cannot move the editor's caret or change the note.
 */
function stopCodeBlockEvent({ event }: { event: Event }): boolean {
  const target = elementOf(event.target)
  if (target === null) return false
  if (target.closest(RENDERED) !== null) return true
  if (target.closest(CONTENT) !== null) return false
  const drag = event.type.startsWith('drag') || event.type === 'drop'
  const control =
    ['INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'].includes(target.tagName) ||
    (target instanceof HTMLElement && target.isContentEditable)
  if (control && !drag) return true
  return !(drag || ['copy', 'paste', 'cut', 'mousedown'].includes(event.type))
}

/** Tiptap's own rule for DOM changes in a node view, with the drawn parts left to themselves. */
function ignoreCodeBlockMutation({ mutation }: { mutation: ViewMutationRecord }): boolean {
  const target = elementOf(mutation.target)
  if (target?.closest(RENDERED) != null) return true
  if (mutation.type === 'selection') return false
  const content = target?.closest(CONTENT) ?? null
  if (content === null) return true
  return content === mutation.target && mutation.type === 'attributes'
}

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
      NoteCodeBlock.extend({
        addNodeView: () =>
          ReactNodeViewRenderer(
            function NoteCodeBlockView(props) {
              return createElement(CodeBlockView, { ...props, context })
            },
            { stopEvent: stopCodeBlockEvent, ignoreMutation: ignoreCodeBlockMutation },
          ),
      }),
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
  const paste: MarkdownPasteState = { rulesOff: false }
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
    markdownPaste(paste),
    wikiLinkRules(context, paste),
    TableCellRules,
    TaskToggle,
    BulletTaskRule,
    CodeHighlight,
    attachmentDrops(context),
    slashMenu(context),
    linkSuggest(context),
  ]
}
