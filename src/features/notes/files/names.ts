import { attachmentFileName, folderName, noteFileName } from '@/vault'
import type { TreeKind } from './tree-model'

export type NameCheck =
  /** `fileName` is what the vault will write; `changed` when it differs from what was typed. */
  { ok: true; fileName: string; changed: boolean } | { ok: false; reason: 'empty' | 'unusable' }

/**
 * The file name a typed name becomes, by the vault's own rules: a note name loses characters a
 * file name or a wikilink cannot hold (`C# básico` becomes `C básico.md`), a folder name the
 * same, another file keeps its extension. Nothing typed, or nothing usable, is refused.
 */
export function checkName(kind: TreeKind, typed: string): NameCheck {
  const trimmed = typed.trim()
  if (trimmed === '') return { ok: false, reason: 'empty' }
  if (kind === 'note') {
    // Typing 'Grafos.md' names the note 'Grafos', not 'Grafos.md.md'.
    const base = /\.md$/i.test(trimmed) ? trimmed.slice(0, -3).trimEnd() : trimmed
    if (base === '') return { ok: false, reason: 'empty' }
    const fileName = noteFileName(base)
    if (fileName === null) return { ok: false, reason: 'unusable' }
    return { ok: true, fileName, changed: fileName !== `${base}.md` }
  }
  if (kind === 'dir') {
    const name = folderName(trimmed)
    return name === null
      ? { ok: false, reason: 'unusable' }
      : { ok: true, fileName: name, changed: name !== trimmed }
  }
  const name = attachmentFileName(trimmed)
  return { ok: true, fileName: name, changed: name !== trimmed }
}

/** The text a rename field starts with: the name as the tree shows it. */
export function editableName(kind: TreeKind, fileName: string): string {
  return kind === 'note' && /\.md$/i.test(fileName) ? fileName.slice(0, -3) : fileName
}
