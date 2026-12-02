import { Extension, type JSONContent } from '@tiptap/core'
import { Slice, type Fragment, type ResolvedPos, type Schema } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { parseMarkdown } from '@/features/notes/markdown/codec'

/**
 * Pasted plain text that is Markdown enters as the blocks the codec reads from it, so pasting
 * `# Título`, a list, `- [ ] tarefa`, a fence, a table or `[[Nota]]` gives a heading, a list, a
 * task, a code block, a table or a link, saved as the Markdown that was pasted.
 *
 * Text stays literal (ProseMirror's own handling) when it is pasted inside a code block, with
 * "paste as plain text", inside a table cell (a cell is one line), or when it is a single line
 * that reads as plain text. HTML on the clipboard (a copy from a page) keeps its own path.
 */

/** Marks that only remember how a character was written; they are not structure. */
const SOURCE_MARKS = new Set(['sourceForm', 'rawText'])
const CELL_TYPES = new Set(['tableCell', 'tableHeader'])

/**
 * The rule: text has structure when it has more than one line, or when its one line reads as
 * something other than a paragraph of plain text (a block other than a paragraph, an inline node
 * such as a link between notes, or a mark such as emphasis, code or a link).
 */
export function hasMarkdownStructure(
  text: string,
  doc: JSONContent = parseMarkdown(text),
): boolean {
  if (text.replace(/\n+$/, '').includes('\n')) return true
  const blocks = doc.content ?? []
  if (blocks.length !== 1) return blocks.length > 1
  const [block] = blocks
  if (block?.type !== 'paragraph') return true
  return (block.content ?? []).some(
    (inline) =>
      inline.type !== 'text' || (inline.marks ?? []).some((mark) => !SOURCE_MARKS.has(mark.type)),
  )
}

function insideCell($context: ResolvedPos): boolean {
  for (let depth = $context.depth; depth > 0; depth--) {
    if (CELL_TYPES.has($context.node(depth).type.name)) return true
  }
  return false
}

/**
 * The parsed blocks as a slice: a paragraph at either end is open, so its text joins the
 * paragraph pasted into; any other block stays whole.
 */
function sliceOf(content: Fragment): Slice | null {
  if (content.childCount === 0) return null
  const open = (index: number) => (content.child(index).type.name === 'paragraph' ? 1 : 0)
  return new Slice(content, open(0), open(content.childCount - 1))
}

function parsePasted(text: string, schema: Schema): Slice | null {
  const normalized = text.replace(/\r\n?/g, '\n')
  let doc: JSONContent
  try {
    doc = parseMarkdown(normalized)
  } catch {
    return null
  }
  return hasMarkdownStructure(normalized, doc) ? sliceOf(schema.nodeFromJSON(doc).content) : null
}

export interface MarkdownPasteState {
  /**
   * True while the paste being applied must not go through the text paste rules: the codec read
   * it (its links are already nodes, and what still looks like a link is code or raw text), or it
   * was pasted as plain text (it stays as pasted).
   */
  rulesOff: boolean
}

export function markdownPaste(state: MarkdownPasteState) {
  return Extension.create({
    name: 'noteMarkdownPaste',
    // Before the ordered list's own plain-text paste handler, which would take a numbered list.
    priority: 1000,
    addProseMirrorPlugins() {
      const schema = this.editor.schema
      // Whether the paste being applied was read by the codec.
      let read = false
      return [
        new Plugin({
          key: new PluginKey('noteMarkdownPaste'),
          props: {
            // Called for every text or HTML paste, before the parser below.
            transformPastedText(text) {
              read = false
              state.rulesOff = false
              return text
            },
            transformPastedHTML(html) {
              read = false
              state.rulesOff = false
              return html
            },
            // ProseMirror's type has no null, but a null result means "use the default parser".
            clipboardTextParser: (text, $context, plain) => {
              const slice = plain || insideCell($context) ? null : parsePasted(text, schema)
              read = slice !== null
              state.rulesOff = plain || read
              return slice as unknown as Slice
            },
            // ProseMirror opens a parsed slice as far as it goes, which would merge a pasted
            // heading or list item into the paragraph pasted into; the codec's blocks keep theirs.
            transformPasted(slice) {
              return read ? (sliceOf(slice.content) ?? slice) : slice
            },
            // A pasted block that is not a paragraph starts a block of its own, instead of
            // having its text joined to the paragraph the caret is in.
            handlePaste(view, _event, slice) {
              if (!state.rulesOff) return false
              const tr = view.state.tr
              if (!read || slice.openStart > 0) {
                // Read by ProseMirror as plain text, or a paragraph first: its usual insertion.
                tr.replaceSelection(slice)
                view.dispatch(
                  tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'),
                )
                return true
              }
              tr.deleteSelection()
              const $from = tr.selection.$from
              if ($from.parent.isTextblock && $from.parent.content.size > 0) {
                if ($from.parentOffset === $from.parent.content.size) {
                  tr.insert($from.after(), $from.parent.type.create())
                  tr.setSelection(TextSelection.create(tr.doc, $from.after() + 1))
                } else if ($from.parentOffset > 0) {
                  tr.split($from.pos)
                }
              }
              tr.replaceSelection(slice)
              view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
              return true
            },
          },
        }),
      ]
    },
  })
}
