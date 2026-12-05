import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { expectUntouched, withHooks } from '@/vault/testing/fs-helpers'
import {
  IMPORTANCE_LEVELS,
  MARKER_KEY,
  NO_MARKER,
  compareMarked,
  isImportant,
  markerOfValue,
  noteMarkerOf,
  noteMarkerValue,
  withNoteMarker,
  writeNoteMarker,
  type NoteMarker,
} from './note-marker'

const marker = (importance: NoteMarker['importance'], pinned = false): NoteMarker => ({
  importance,
  pinned,
})

/** The lines of `after` that differ from `before`, which must have as many lines. */
function changedLines(before: string, after: string): string[] {
  const a = before.split('\n')
  const b = after.split('\n')
  return b.filter((line, index) => line !== a[index])
}

describe('note marker: the format', () => {
  it('has three levels and pinned, on the `marker` key', () => {
    expect(MARKER_KEY).toBe('marker')
    expect(IMPORTANCE_LEVELS).toEqual(['alta', 'media', 'baixa'])
    expect(NO_MARKER).toEqual({ importance: null, pinned: false })
  })

  it('reads a word or a list, accents and case aside; the first level counts', () => {
    expect(markerOfValue('alta')).toEqual(marker('alta'))
    expect(markerOfValue('Média')).toEqual(marker('media'))
    expect(markerOfValue('fixada')).toEqual(marker(null, true))
    expect(markerOfValue(['fixada', 'baixa'])).toEqual(marker('baixa', true))
    expect(markerOfValue('fixada, alta')).toEqual(marker('alta', true))
    expect(markerOfValue(['baixa', 'alta'])).toEqual(marker('baixa'))
  })

  it('reads anything else as no marker, ignoring words it does not know', () => {
    for (const value of [undefined, null, 42, true, {}, '', 'urgente', [1, 2], [['alta']]]) {
      expect(markerOfValue(value)).toEqual(NO_MARKER)
    }
    expect(markerOfValue(['urgente', 'alta'])).toEqual(marker('alta'))
  })

  it("reads a note's marker from its text without a YAML library", () => {
    expect(noteMarkerOf('---\nid: 1\nmarker: alta\n---\nTexto\n')).toEqual(marker('alta'))
    expect(noteMarkerOf('---\nmarker: ["fixada","media"]\n---\n')).toEqual(marker('media', true))
    expect(noteMarkerOf("---\nmarker: [fixada, 'baixa'] # nota\n---\n")).toEqual(
      marker('baixa', true),
    )
    expect(noteMarkerOf('Sem frontmatter\n')).toEqual(NO_MARKER)
    expect(noteMarkerOf('---\nmarker:\n  - alta\n---\n')).toEqual(NO_MARKER)
  })

  it('writes one word when it can and a one-line list otherwise', () => {
    expect(noteMarkerValue(marker('alta'))).toBe('alta')
    expect(noteMarkerValue(marker(null, true))).toBe('fixada')
    expect(noteMarkerValue(marker('media', true))).toEqual(['fixada', 'media'])
    expect(noteMarkerValue(NO_MARKER)).toBeNull()
  })

  it('keeps words it does not know that the line already had', () => {
    expect(noteMarkerValue(marker('alta'), '["urgente","baixa"]')).toEqual(['alta', 'urgente'])
    expect(noteMarkerValue(NO_MARKER, '[fixada, urgente]')).toBe('urgente')
    // Only plain words are kept: anything else on the line is not carried over.
    expect(noteMarkerValue(marker('alta'), '["a b", "x:y"]')).toBe('alta')
  })

  it('tells what counts as important and orders marked notes', () => {
    expect(isImportant(marker('alta'))).toBe(true)
    expect(isImportant(marker('baixa'))).toBe(true)
    expect(isImportant(marker(null, true))).toBe(true)
    expect(isImportant(NO_MARKER)).toBe(false)
    const notes = [
      { title: 'b', marker: marker('baixa') },
      { title: 'a', marker: marker('alta') },
      { title: 'c', marker: marker(null, true) },
      { title: 'd', marker: marker('media') },
      { title: 'e', marker: marker('baixa', true) },
    ]
    expect([...notes].sort(compareMarked).map((note) => note.title)).toEqual([
      'e',
      'c',
      'a',
      'd',
      'b',
    ])
  })
})

describe('note marker: editing the text (Z4)', () => {
  const note =
    '---\nid: 01J\ntags: [grafos]   # assuntos\ncreated: 2026-12-01\n---\n# Grafos\n\nCorpo.\n'

  it('adds, changes and removes only the marker line', () => {
    const added = withNoteMarker(note, marker('alta'))
    expect(added).toEqual({
      ok: true,
      changed: true,
      text: '---\nid: 01J\ntags: [grafos]   # assuntos\ncreated: 2026-12-01\nmarker: alta\n---\n# Grafos\n\nCorpo.\n',
    })
    if (!added.ok) return
    const changed = withNoteMarker(added.text, marker('media', true))
    if (!changed.ok) throw new Error('refused')
    expect(changedLines(added.text, changed.text)).toEqual(['marker: ["fixada","media"]'])
    const removed = withNoteMarker(changed.text, NO_MARKER)
    expect(removed).toEqual({ ok: true, changed: true, text: note })
  })

  it('keeps CRLF, a BOM and the comment after the value', () => {
    const text = '﻿---\r\nmarker: baixa # depois\r\n---\r\nCorpo\r\n'
    expect(withNoteMarker(text, marker('alta'))).toEqual({
      ok: true,
      changed: true,
      text: '﻿---\r\nmarker: alta # depois\r\n---\r\nCorpo\r\n',
    })
  })

  it('creates a frontmatter holding only the marker, and takes it away again', () => {
    const text = 'Corpo sem frontmatter.\n'
    const added = withNoteMarker(text, marker(null, true))
    expect(added).toEqual({
      ok: true,
      changed: true,
      text: '---\nmarker: fixada\n---\nCorpo sem frontmatter.\n',
    })
    if (!added.ok) return
    expect(withNoteMarker(added.text, NO_MARKER)).toEqual({ ok: true, changed: true, text })
  })

  it('changes nothing when the marker is already the one asked for', () => {
    expect(withNoteMarker('---\nmarker: Alta\n---\n', marker('alta'))).toMatchObject({
      ok: true,
      changed: false,
    })
  })

  it('refuses a frontmatter it cannot edit line by line', () => {
    expect(withNoteMarker('---\nmarker:\n  - alta\n---\n', marker('baixa'))).toEqual({
      ok: false,
      reason: 'multi-line',
    })
    expect(withNoteMarker('---\nmarker: alta\nmarker: baixa\n---\n', marker('baixa'))).toEqual({
      ok: false,
      reason: 'duplicate-key',
    })
  })
})

describe('note marker: writing a note', () => {
  async function vault(text: string): Promise<VaultFS> {
    const fs = createMemoryVaultFS()
    await fs.write('notes/Grafos.md', text)
    return fs
  }

  it('writes only the marker line, and says so', async () => {
    const before = '---\nid: 01J\n---\n# Grafos\n\nCorpo.\n'
    const fs = await vault(before)
    const result = await writeNoteMarker(fs, 'notes/Grafos.md', marker('alta'))
    expect(result).toMatchObject({ status: 'saved', marker: marker('alta') })
    const after = (await fs.readText('notes/Grafos.md')).text
    expect(after).toBe('---\nid: 01J\nmarker: alta\n---\n# Grafos\n\nCorpo.\n')
  })

  it('writes nothing when the marker is already set', async () => {
    const fs = await vault('---\nmarker: alta\n---\n')
    const result = await expectUntouched(fs, () =>
      writeNoteMarker(fs, 'notes/Grafos.md', marker('alta')),
    )
    expect(result.status).toBe('saved')
  })

  it('applies the marker over a change made meanwhile elsewhere, keeping that change', async () => {
    const base = await vault('---\nid: 01J\n---\nCorpo.\n')
    let raced = false
    const fs = withHooks(base, {
      beforeWrite: async (path) => {
        if (raced) return
        raced = true
        await base.write(path, '---\nid: 01J\n---\nCorpo editado em outro aparelho.\n')
      },
    })
    const result = await writeNoteMarker(fs, 'notes/Grafos.md', marker(null, true))
    expect(result.status).toBe('saved')
    expect((await base.readText('notes/Grafos.md')).text).toBe(
      '---\nid: 01J\nmarker: fixada\n---\nCorpo editado em outro aparelho.\n',
    )
  })

  it('gives up, writing nothing, when the note keeps changing', async () => {
    const base = await vault('---\nid: 01J\n---\nCorpo.\n')
    let count = 0
    const fs = withHooks(base, {
      beforeWrite: async (path) => {
        count++
        await base.write(path, `---\nid: 01J\n---\nVersão ${String(count)}.\n`)
      },
    })
    expect(await writeNoteMarker(fs, 'notes/Grafos.md', marker('alta'))).toEqual({
      status: 'changed',
    })
    expect((await base.readText('notes/Grafos.md')).text).not.toContain('marker')
  })

  it('reports a missing note and a frontmatter it cannot edit, writing nothing', async () => {
    const fs = await vault('---\nmarker:\n  - alta\n---\n')
    await expectUntouched(fs, async () => {
      expect(await writeNoteMarker(fs, 'notes/Sumiu.md', marker('alta'))).toEqual({
        status: 'missing',
      })
      expect(await writeNoteMarker(fs, 'notes/Grafos.md', marker('alta'))).toEqual({
        status: 'refused',
        reason: 'multi-line',
      })
    })
  })

  it('refuses a path that is not a note', async () => {
    const fs = await vault('')
    await expect(writeNoteMarker(fs, 'drawings/x.excalidraw', marker('alta'))).rejects.toThrow(
      TypeError,
    )
  })
})
