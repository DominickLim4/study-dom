import { Extension } from '@tiptap/core'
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
