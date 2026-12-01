import { Extension } from '@tiptap/core'
import { DOMParser, type ParseOptions } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'

/**
 * Reads typed text back from the page exactly as it is shown.
 *
 * The codec keeps a soft line break as a newline inside the text. When ProseMirror reads a changed
 * paragraph back from the page it normally turns such a newline into a hard break node (or a
 * space), so typing anywhere in a hard-wrapped paragraph would rewrite its other lines. The
 * paragraph's text is shown with its whitespace (pre-wrap), so reading it back with all
 * whitespace kept gives the document plus the typed change, and nothing else. Pasting still goes
 * through the ordinary parser.
 */
export const FaithfulTextParsing = Extension.create({
  name: 'noteFaithfulTextParsing',
  addProseMirrorPlugins() {
    const ordinary = DOMParser.fromSchema(this.editor.schema)
    class FaithfulParser extends DOMParser {
      override parse(dom: globalThis.Node, options: ParseOptions = {}) {
        const keep: ParseOptions =
          options.preserveWhitespace === true ? { ...options, preserveWhitespace: 'full' } : options
        return super.parse(dom, keep)
      }
    }
    const faithful = new FaithfulParser(this.editor.schema, ordinary.rules)
    return [
      new Plugin({
        key: new PluginKey('noteFaithfulTextParsing'),
        props: { domParser: faithful, clipboardParser: ordinary },
      }),
    ]
  },
})
