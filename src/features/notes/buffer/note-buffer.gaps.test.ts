import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { readNote } from '@/vault'
import { openNoteBuffer } from './note-buffer'

// KNOWN GAP, reported and left as it is (this module's behavior is not changed by the file tree
// work): a disk check that started before `retarget` finishes after it and marks the buffer
// 'missing' at its new, existing path. The notes area avoids it by holding the paths it moves
// (NotesWorkspace.hold) so no check starts during its own renames. When the gap is closed, this
// test fails: turn `it.fails` into `it`.
describe('NoteBuffer: known gaps', () => {
  it.fails('a disk check started before retarget does not undo it', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/a.md', 'A\n')
    const buffer = await openNoteBuffer(fs, 'notes/a.md', { drafts: null })
    await fs.rename('notes/a.md', 'notes/b.md')

    const moved = await readNote(fs, 'notes/b.md')

    // The check asks the disk about the old path; the retarget lands before the answer does.
    const checking = buffer.checkDisk()
    const retargeting = buffer.retarget(moved)
    await Promise.all([checking, retargeting])

    expect(buffer.path).toBe('notes/b.md')
    expect(buffer.getView().status.kind).toBe('saved')
  })
})
