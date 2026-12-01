import type { AnyExtension } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import Text from '@tiptap/extension-text'
import {
  NoteBlockquote,
  NoteBold,
  NoteBulletList,
  NoteCode,
  NoteCodeBlock,
  NoteDocument,
  NoteHardBreak,
  NoteHeading,
  NoteHorizontalRule,
  NoteImage,
  NoteItalic,
  NoteLink,
  NoteListItem,
  NoteLists,
  NoteOrderedList,
  NoteParagraph,
  NoteStrike,
  NoteTable,
  NoteTaskItem,
  NoteTaskList,
  RawBlock,
  RawText,
  SourceForm,
  VerbatimBlocks,
  WikiLink,
} from './nodes'

/**
 * The node and mark types a note can hold. The editor and the codec must share this list so a
 * document parsed by the codec always fits the editor schema and vice versa. Editor-only behaviour
 * (history, cursors, keymaps, input rules) is added on top by the editor.
 */
export function noteSchemaExtensions(): AnyExtension[] {
  return [
    NoteDocument,
    NoteParagraph,
    Text,
    NoteHeading,
    NoteBlockquote,
    NoteBulletList,
    NoteOrderedList,
    NoteListItem,
    NoteTaskList,
    NoteTaskItem,
    NoteLists,
    NoteCodeBlock,
    NoteHorizontalRule,
    NoteHardBreak,
    TableKit.configure({ table: false }),
    NoteTable,
    NoteImage,
    RawBlock,
    VerbatimBlocks,
    WikiLink,
    NoteBold,
    NoteItalic,
    NoteStrike,
    NoteCode,
    NoteLink,
    RawText,
    SourceForm,
  ]
}
