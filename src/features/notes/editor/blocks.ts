import { Extension, InputRule } from '@tiptap/core'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state'
import { TableMap, cellAround } from '@tiptap/pm/tables'

// Editing rules for blocks whose Markdown form is narrow.

const CELL_TYPES = new Set(['tableCell', 'tableHeader'])

/** Ranges of the final document touched by `transactions`. */
function changedRanges(transactions: readonly Transaction[]): [number, number][] {
  let ranges: [number, number][] = []
  for (const tr of transactions) {
    if (!tr.docChanged) continue
    for (const map of tr.mapping.maps) {
      ranges = ranges.map(([from, to]) => [map.map(from, -1), map.map(to, 1)])
      map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
        ranges.push([newStart, newEnd])
      })
    }
  }
  return ranges
}

function needsFlattening(cell: ProseMirrorNode): boolean {
  if (cell.childCount !== 1) return true
  const only = cell.firstChild
  if (only?.type.name !== 'paragraph') return true
  let hardBreak = false
  only.forEach((child) => {
    if (child.type.name === 'hardBreak') hardBreak = true
  })
  return hardBreak
}

/** One paragraph holding all the inline content of `cell`, with spaces where breaks were. */
function flattened(cell: ProseMirrorNode, state: EditorState): ProseMirrorNode {
  const { schema } = state
  const inline: ProseMirrorNode[] = []
  cell.descendants((child) => {
    if (!child.isTextblock) return true
    if (inline.length > 0) inline.push(schema.text(' '))
    child.forEach((piece) => {
      inline.push(piece.type.name === 'hardBreak' ? schema.text(' ') : piece)
    })
    return false
  })
  const paragraph = schema.nodes['paragraph']
  if (paragraph === undefined) throw new Error('the note schema has paragraphs')
  return paragraph.create(null, Fragment.fromArray(inline))
}

const cellKey = new PluginKey('noteTableCells')

/** Moves the cursor to the end of the cell below, adding a row when there is none. */
function moveDown(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined): boolean {
  const $cell = cellAround(state.selection.$head)
  if ($cell === null) return false
  if (dispatch === undefined) return true
  const table = $cell.node(-1)
  const tableStart = $cell.start(-1)
  const map = TableMap.get(table)
  const rect = map.findCell($cell.pos - tableStart)
  const tr = state.tr
  let tableNode = table
  if (rect.bottom >= map.height) {
    const rowType = state.schema.nodes['tableRow']
    const cellType = state.schema.nodes['tableCell']
    const paragraph = state.schema.nodes['paragraph']
    if (!rowType || !cellType || !paragraph) return false
    const cells = Array.from({ length: map.width }, () => cellType.create(null, paragraph.create()))
    const rowEnd = tableStart + table.content.size
    tr.insert(rowEnd, rowType.create(null, cells))
    tableNode = tr.doc.nodeAt(tableStart - 1) ?? table
  }
  const next = TableMap.get(tableNode)
  const below = next.map[rect.bottom * next.width + rect.left]
  if (below === undefined) return false
  const cellPos = tableStart + below
  const cell = tr.doc.nodeAt(cellPos)
  if (cell === null) return false
  tr.setSelection(TextSelection.create(tr.doc, cellPos + cell.nodeSize - 2))
  dispatch(tr.scrollIntoView())
  return true
}

/**
 * A table cell holds one paragraph, as a Markdown table row can only hold one line: Enter moves
 * to the cell below (adding a row at the end), Shift+Enter does nothing, and an edit that leaves
 * more than a paragraph in a cell (a paste, a block typed in) is joined back into one line.
 */
export const TableCellRules = Extension.create({
  name: 'noteTableCells',
  priority: 200,

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => moveDown(editor.state, editor.view.dispatch),
      'Shift-Enter': ({ editor }) => cellAround(editor.state.selection.$head) !== null,
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: cellKey,
        appendTransaction(transactions, _oldState, newState) {
          const ranges = changedRanges(transactions)
          if (ranges.length === 0) return null
          const doc = newState.doc
          const cells = new Map<number, ProseMirrorNode>()
          for (const [from, to] of ranges) {
            doc.nodesBetween(
              Math.max(0, Math.min(from, doc.content.size)),
              Math.max(0, Math.min(to, doc.content.size)),
              (node, pos) => {
                if (CELL_TYPES.has(node.type.name)) {
                  if (needsFlattening(node)) cells.set(pos, node)
                  return false
                }
                return true
              },
            )
          }
          if (cells.size === 0) return null
          const tr = newState.tr
          for (const [pos, cell] of [...cells].sort(([a], [b]) => b - a)) {
            tr.replaceWith(pos + 1, pos + cell.nodeSize - 1, flattened(cell, newState))
          }
          return tr
        },
      }),
    ]
  },
})

/** `[ ] `, `[x] ` or `[X] ` typed at the start of a bullet item's first line. */
const TASK_MARKER = /^\[([ xX])\]\s$/

/**
 * Converts the bullet item at `range` into a task item, as `- [ ] ` is how a task is written in
 * Markdown and `- ` has already made the line a bullet by the time the box is typed. The schema
 * keeps bullet and task items in separate lists, so the list is split around the item, the way
 * the codec reads a mixed Markdown list, and the new task list joins a task list right next to
 * it when both use the same bullet. Returns false when the range is not at the start of the
 * first paragraph of a bullet item (an ordered item, a paragraph, a later paragraph of an item).
 */
function bulletToTask(tr: Transaction, from: number, to: number, checked: boolean): boolean {
  const { schema } = tr.doc.type
  const taskList = schema.nodes['taskList']
  const taskItem = schema.nodes['taskItem']
  const bulletList = schema.nodes['bulletList']
  if (!taskList || !taskItem || !bulletList) return false
  const $from = tr.doc.resolve(from)
  const depth = $from.depth
  if (depth < 3 || $from.parentOffset !== 0 || $from.parent.type.name !== 'paragraph') return false
  const item = $from.node(depth - 1)
  const list = $from.node(depth - 2)
  if (item.type.name !== 'listItem' || list.type !== bulletList || $from.index(depth - 1) !== 0) {
    return false
  }
  const listPos = $from.before(depth - 2)
  const index = $from.index(depth - 2)
  const container = $from.node(depth - 3)
  const listIndex = $from.index(depth - 3)

  tr.delete(from, to)
  const edited = tr.doc.nodeAt(listPos)
  const editedItem = edited?.maybeChild(index)
  if (!edited || !editedItem || !taskItem.validContent(editedItem.content)) return false

  const items = (start: number, end: number): ProseMirrorNode[] => {
    const nodes: ProseMirrorNode[] = []
    for (let i = start; i < end; i++) nodes.push(edited.child(i))
    return nodes
  }
  const sameBullet = (node: ProseMirrorNode | null): node is ProseMirrorNode =>
    node?.type === taskList && node.attrs['bullet'] === list.attrs['bullet']
  const before = items(0, index)
  const after = items(index + 1, edited.childCount)
  const previous = before.length === 0 ? container.maybeChild(listIndex - 1) : null
  const next = after.length === 0 ? container.maybeChild(listIndex + 1) : null
  const joinPrevious = sameBullet(previous)
  const joinNext = sameBullet(next)

  const tasks: ProseMirrorNode[] = []
  if (joinPrevious) previous.forEach((child) => tasks.push(child))
  const caretOffset = tasks.reduce((size, child) => size + child.nodeSize, 0)
  tasks.push(taskItem.create({ checked }, editedItem.content))
  if (joinNext) next.forEach((child) => tasks.push(child))

  const pieces: ProseMirrorNode[] = []
  if (before.length > 0) pieces.push(bulletList.create(list.attrs, before))
  pieces.push(taskList.create(joinPrevious ? previous.attrs : list.attrs, tasks))
  if (after.length > 0) pieces.push(bulletList.create(list.attrs, after))

  const replaceFrom = joinPrevious ? listPos - previous.nodeSize : listPos
  const replaceTo = listPos + edited.nodeSize + (joinNext ? next.nodeSize : 0)
  tr.replaceWith(replaceFrom, replaceTo, pieces)
  // Into the task list, past the items before this one, into the item and its paragraph.
  const caret = replaceFrom + (before.length > 0 ? (pieces[0]?.nodeSize ?? 0) : 0) + caretOffset + 3
  tr.setSelection(TextSelection.create(tr.doc, caret))
  return true
}

/** Typing a task box at the start of a bullet item makes it a task item. */
export const BulletTaskRule = Extension.create({
  name: 'noteBulletTask',
  // Checked before the task item's own rule, which only wraps paragraphs outside lists.
  priority: 200,
  addInputRules() {
    return [
      new InputRule({
        find: TASK_MARKER,
        handler: ({ state, range, match }) => {
          const box = match[1]
          if (box === undefined) return null
          return bulletToTask(state.tr, range.from, range.to, box !== ' ') ? undefined : null
        },
      }),
    ]
  },
})

/** Mod+Enter checks or unchecks the task item the cursor is in. */
export const TaskToggle = Extension.create({
  name: 'noteTaskToggle',
  // Before the hard break's own Mod+Enter, which still applies outside task items.
  priority: 200,
  addKeyboardShortcuts() {
    return {
      'Mod-Enter': ({ editor }) => {
        const { $head } = editor.state.selection
        for (let depth = $head.depth; depth > 0; depth--) {
          const node = $head.node(depth)
          if (node.type.name !== 'taskItem') continue
          const pos = $head.before(depth)
          editor.view.dispatch(
            editor.state.tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              checked: node.attrs['checked'] !== true,
            }),
          )
          return true
        }
        return false
      },
    }
  },
})
