import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { parseTasks } from '@/vault'

/**
 * Where the caret goes to stand on the task written at body line `line`: the end of the task's
 * text. The index knows a task by its line in the body and the editor's document has no lines, so
 * the task is found by its place among the note's tasks (the n-th task of the body is the n-th task
 * item of the document). Null when that line holds no task or the two counts disagree.
 */
export function taskPosition(doc: ProseMirrorNode, body: string, line: number): number | null {
  const tasks = parseTasks(body)
  const ordinal = tasks.findIndex((task) => task.line === line)
  if (ordinal === -1) return null
  let count = 0
  let items = 0
  doc.descendants((node) => {
    if (node.type.name === 'taskItem') items++
    return true
  })
  if (items !== tasks.length) return null
  let at: number | null = null
  doc.descendants((node, pos) => {
    if (at !== null) return false
    if (node.type.name !== 'taskItem') return true
    if (count++ !== ordinal) return true
    const first = node.firstChild
    at = first?.isTextblock === true ? pos + 1 + first.nodeSize - 1 : pos + 1
    return false
  })
  return at
}
