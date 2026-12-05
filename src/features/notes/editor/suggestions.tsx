import { shift } from '@floating-ui/dom'
import { Extension, type Editor, type Range } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { ReactRenderer } from '@tiptap/react'
import Suggestion, {
  exitSuggestion,
  type SuggestionMatch,
  type SuggestionOptions,
  type SuggestionProps,
  type Trigger,
} from '@tiptap/suggestion'
import {
  Code,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  ListTodo,
  Minus,
  PenTool,
  Plus,
  Quote,
  SquareStack,
  Table,
  Type,
  type LucideIcon,
} from 'lucide-react'
import { activityYaml, foldText, isLinkTarget, type NewActivity } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import { storeAndInsert } from './attachments'
import type { NoteEditorContext } from './context'
import {
  SuggestionList,
  type SuggestionListHandle,
  type SuggestionListProps,
  type SuggestionOption,
} from './SuggestionList'

const text = notesStrings.editor

let listCounter = 0

function insideTable(editor: Editor): boolean {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name
    if (name === 'tableCell' || name === 'tableHeader') return true
  }
  return false
}

function inCode(editor: Editor, range: Range): boolean {
  const $from = editor.state.doc.resolve(range.from)
  if ($from.parent.type.spec.code === true) return true
  return ($from.nodeAfter?.marks ?? []).some((mark) => mark.type.spec.code === true)
}

/** Shows a suggestion list for one plugin; `options` turns the plugin's items into list rows. */
function listRenderer<I>(
  pluginKey: PluginKey,
  label: string,
  empty: (props: SuggestionProps<I, I>) => string,
  options: (items: I[]) => SuggestionOption[],
): NonNullable<SuggestionOptions<I, I>['render']> {
  return () => {
    let renderer: ReactRenderer<SuggestionListHandle, SuggestionListProps> | null = null
    let unmount: (() => void) | null = null
    let latest: SuggestionProps<I, I> | null = null
    const id = `note-suggest-${String(++listCounter)}`
    const propsFor = (props: SuggestionProps<I, I>): SuggestionListProps => ({
      editor: props.editor,
      id,
      label,
      options: options(props.items),
      empty: empty(props),
      onChoose: (index) => {
        const item = latest?.items[index]
        if (item !== undefined) latest?.command(item)
      },
    })
    return {
      onStart(props) {
        latest = props
        renderer = new ReactRenderer(SuggestionList, {
          editor: props.editor,
          props: propsFor(props),
          className: 'note-suggest-layer',
        })
        unmount = props.mount(renderer.element)
      },
      onUpdate(props) {
        latest = props
        renderer?.updateProps(propsFor(props))
      },
      onKeyDown({ event, view }) {
        if (event.key === 'Escape') {
          exitSuggestion(view, pluginKey)
          return true
        }
        return renderer?.ref?.onKeyDown(event) ?? false
      },
      onExit() {
        unmount?.()
        renderer?.destroy()
        unmount = null
        renderer = null
        latest = null
      },
    }
  }
}

// ---- the / menu ---------------------------------------------------------------------------------

interface SlashItem {
  id: keyof typeof text.slash.items
  icon: LucideIcon
  keywords: string
  /** Offered inside a table cell, which holds only a line of text. */
  inline: boolean
  /** Offered only when the app provides what it needs. */
  available?: (context: NoteEditorContext) => boolean
  run: (editor: Editor, range: Range, context: NoteEditorContext) => void
}

const SLASH_ITEMS: readonly SlashItem[] = [
  {
    id: 'paragraph',
    icon: Type,
    keywords: 'paragrafo texto normal p',
    inline: false,
    run: (editor, range) => editor.chain().focus().deleteRange(range).setParagraph().run(),
  },
  {
    id: 'heading1',
    icon: Heading1,
    keywords: 'titulo cabecalho h1 heading',
    inline: false,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 1 }).run(),
  },
  {
    id: 'heading2',
    icon: Heading2,
    keywords: 'titulo cabecalho h2 heading subtitulo',
    inline: false,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 2 }).run(),
  },
  {
    id: 'heading3',
    icon: Heading3,
    keywords: 'titulo cabecalho h3 heading',
    inline: false,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 3 }).run(),
  },
  {
    id: 'bulletList',
    icon: List,
    keywords: 'lista marcadores bullet itens',
    inline: false,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleBulletList().run(),
  },
  {
    id: 'orderedList',
    icon: ListOrdered,
    keywords: 'lista numerada ordenada passos numeros',
    inline: false,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
  },
  {
    id: 'taskList',
    icon: ListChecks,
    keywords: 'tarefas todo checklist caixas marcar',
    inline: false,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleTaskList().run(),
  },
  {
    id: 'blockquote',
    icon: Quote,
    keywords: 'citacao quote destaque',
    inline: false,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleBlockquote().run(),
  },
  {
    id: 'codeBlock',
    icon: Code,
    keywords: 'codigo code programa bloco',
    inline: false,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleCodeBlock().run(),
  },
  {
    id: 'table',
    icon: Table,
    keywords: 'tabela colunas linhas grade',
    inline: false,
    run: (editor, range) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run(),
  },
  {
    id: 'rule',
    icon: Minus,
    keywords: 'divisoria regua linha separador hr',
    inline: false,
    run: (editor, range) => editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
  },
  {
    id: 'image',
    icon: Image,
    keywords: 'imagem foto figura arquivo anexo',
    inline: true,
    run: (editor, range, context) => {
      editor.chain().focus().deleteRange(range).run()
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.multiple = true
      input.addEventListener('change', () => {
        const files = Array.from(input.files ?? [])
        if (files.length > 0)
          void storeAndInsert(editor.view, context, files, editor.state.selection.from)
      })
      input.click()
    },
  },
  {
    id: 'drawing',
    icon: PenTool,
    keywords: 'desenho diagrama excalidraw esboco figura',
    inline: true,
    available: (context) => context.createDrawing !== undefined,
    run: (editor, range, context) => {
      editor.chain().focus().deleteRange(range).run()
      const create = context.createDrawing
      if (create === undefined) return
      const at = editor.state.selection.from
      create().then(
        (path) => {
          const type = editor.state.schema.nodes['wikiLink']
          if (editor.isDestroyed || type === undefined) return
          const target = context.linkTextFor(path, context.path())
          const position = Math.min(at, editor.state.doc.content.size)
          editor.view.dispatch(
            editor.state.tr.insert(
              position,
              type.create({ target, heading: null, alias: null, embed: true }),
            ),
          )
          context.openNote(path, { beside: true })
        },
        () => {
          context.announce(notesStrings.notices.drawingFailed, 'negative')
        },
      )
    },
  },
  {
    id: 'card',
    icon: SquareStack,
    keywords: 'cartao revisao flashcard pergunta resposta memorizar card',
    inline: false,
    run: (editor, range) => {
      const { front, back } = text.slash.placeholders
      insertActivity(editor, range, { kind: 'card', front, back }, front)
    },
  },
  {
    id: 'quiz',
    icon: ListTodo,
    keywords: 'pergunta multipla escolha quiz teste opcoes',
    inline: false,
    run: (editor, range) => {
      const { question, right, other, explanation } = text.slash.placeholders
      insertActivity(
        editor,
        range,
        { kind: 'quiz', question, options: [right, other], answer: 0, explanation },
        question,
      )
    },
  },
  {
    id: 'link',
    icon: Link2,
    keywords: 'link nota wikilink referencia',
    inline: true,
    run: (editor, range) => editor.chain().focus().deleteRange(range).insertContent('[[').run(),
  },
]

/**
 * Inserts an activity block (a review card, a quiz) written by the vault's own writer, with its
 * first placeholder selected: the block shows its source while the caret is in it, so the person
 * types over the placeholders.
 */
function insertActivity(editor: Editor, range: Range, activity: NewActivity, first: string): void {
  const source = activityYaml(activity).replace(/\n$/u, '')
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent({
      type: 'codeBlock',
      attrs: { language: activity.kind },
      content: [{ type: 'text', text: source }],
    })
    .run()
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at !== -1) return false
    if (node.type.name === 'codeBlock' && node.textContent === source) {
      at = pos + 1
      return false
    }
    return true
  })
  if (at === -1) return
  const offset = source.indexOf(first)
  editor.commands.setTextSelection({ from: at + offset, to: at + offset + first.length })
}

function matchesQuery(item: SlashItem, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = foldText(`${text.slash.items[item.id]} ${item.keywords}`)
  return words.every((word) => haystack.includes(word))
}

export function slashMenu(context: NoteEditorContext) {
  const pluginKey = new PluginKey('noteSlashMenu')
  return Extension.create({
    name: 'noteSlashMenu',
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          pluginKey,
          char: '/',
          floatingUi: { strategy: 'fixed', middleware: [shift({ padding: 8 })] },
          allow: ({ editor, range }) => editor.isEditable && !inCode(editor, range),
          items: ({ query, editor }) => {
            const table = insideTable(editor)
            return SLASH_ITEMS.filter(
              (item) =>
                (!table || item.inline) &&
                (item.available?.(context) ?? true) &&
                matchesQuery(item, query),
            )
          },
          command: ({ editor, range, props }) => {
            props.run(editor, range, context)
          },
          render: listRenderer<SlashItem>(
            pluginKey,
            text.slash.label,
            () => text.slash.empty,
            (items) =>
              items.map((item) => {
                const Icon = item.icon
                return {
                  key: item.id,
                  title: text.slash.items[item.id],
                  hint: text.slash.hints[item.id],
                  icon: <Icon />,
                }
              }),
          ),
        }),
      ]
    },
  })
}

// ---- [[ links -----------------------------------------------------------------------------------

type LinkItem =
  | { kind: 'note'; path: string; title: string; folder: string; text: string }
  | { kind: 'new'; target: string }

/** `[[` (or `![[`) before the cursor in the same block, with what was typed after it. */
export function findLinkTrigger({ $position }: Trigger): SuggestionMatch {
  const parent = $position.parent
  if (parent.type.spec.code === true) return null
  const offset = $position.parentOffset
  const before = parent.textBetween(Math.max(0, offset - 200), offset, undefined, '￼')
  const at = before.lastIndexOf('[[')
  if (at === -1) return null
  const query = before.slice(at + 2)
  if (/[[\]\n￼|#^]/.test(query)) return null
  const embed = at > 0 && before.charAt(at - 1) === '!'
  const start = embed ? at - 1 : at
  return {
    range: { from: $position.pos - (before.length - start), to: $position.pos },
    query,
    text: before.slice(start),
  }
}

export function linkSuggest(context: NoteEditorContext) {
  const pluginKey = new PluginKey('noteLinkSuggest')
  return Extension.create({
    name: 'noteLinkSuggest',
    addProseMirrorPlugins() {
      return [
        Suggestion<LinkItem, LinkItem>({
          editor: this.editor,
          pluginKey,
          char: '[[',
          floatingUi: { strategy: 'fixed', middleware: [shift({ padding: 8 })] },
          findSuggestionMatch: findLinkTrigger,
          allow: ({ editor, range }) => editor.isEditable && !inCode(editor, range),
          items: async ({ query }) => {
            // Right after the app opens the index may still be reading the vault.
            await context.links.whenLoaded()
            const notes: LinkItem[] = context.links
              .suggest(query, context.path())
              .map((suggestion) => ({ kind: 'note', ...suggestion }))
            const target = query.trim()
            const exact = notes.some(
              (item) => item.kind === 'note' && foldText(item.title) === foldText(target),
            )
            if (target !== '' && !exact && isLinkTarget(target)) notes.push({ kind: 'new', target })
            return notes
          },
          command: ({ editor, range, props }) => {
            const embed = editor.state.doc.textBetween(range.from, range.from + 1) === '!'
            const target = props.kind === 'note' ? props.text : props.target
            editor
              .chain()
              .focus()
              .insertContentAt(range, {
                type: 'wikiLink',
                attrs: { target, heading: null, alias: null, embed },
              })
              .run()
          },
          render: listRenderer<LinkItem>(
            pluginKey,
            text.linkSuggest.label,
            (props) =>
              props.loading ? text.linkSuggest.loading : text.linkSuggest.empty(props.query.trim()),
            (items) =>
              items.map((item) =>
                item.kind === 'note'
                  ? {
                      key: item.path,
                      title: item.title,
                      hint: item.folder === '' ? text.linkSuggest.root : item.folder,
                      icon: <FileText />,
                    }
                  : {
                      key: `new:${item.target}`,
                      title: text.linkSuggest.create(item.target),
                      icon: <Plus />,
                    },
              ),
          ),
        }),
      ]
    },
  })
}
