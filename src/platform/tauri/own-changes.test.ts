import { describe, expect, it } from 'vitest'
import { OwnChanges } from './own-changes'

const file = (size: number, mtime: number) => ({ kind: 'file' as const, size, mtime })
const dir = { kind: 'dir' as const }

describe('own changes', () => {
  it('recognizes a file it wrote while the file still has the stat it left', () => {
    let now = 0
    const own = new OwnChanges(() => now)
    own.wrote('notes/a.md', { size: 3, mtime: 10 })

    expect(own.isOwn('notes/a.md', file(3, 10))).toBe(true)
    expect(own.isOwn('notes/a.md', file(3, 11))).toBe(false)
    expect(own.isOwn('notes/a.md', null)).toBe(false)
    now = 1
    expect(own.isOwn('notes/b.md', file(3, 10))).toBe(false)
  })

  it('recognizes what it removed, below it too, only while it is still gone', () => {
    const own = new OwnChanges(() => 0)
    own.removed('notes')

    expect(own.isOwn('notes', null)).toBe(true)
    expect(own.isOwn('notes/deep/a.md', null)).toBe(true)
    expect(own.isOwn('notes/deep/a.md', file(1, 1))).toBe(false)
    expect(own.isOwn('notesX/a.md', null)).toBe(false)
  })

  it('recognizes a moved folder at its new place, but not what changes inside it', () => {
    const own = new OwnChanges(() => 0)
    own.movedFolder('notes', 'arquivo/notes')

    expect(own.isOwn('notes/a.md', null)).toBe(true)
    expect(own.isOwn('arquivo/notes', dir)).toBe(true)
    expect(own.isOwn('arquivo/notes', null)).toBe(false)
    expect(own.isOwn('arquivo/notes/a.md', file(1, 1))).toBe(false)
  })

  it('recognizes a moved file only while it keeps the stat it had when moved', () => {
    const own = new OwnChanges(() => 0)
    own.movedFile('a.md', 'b.md', { size: 3, mtime: 10 })

    expect(own.isOwn('a.md', null)).toBe(true)
    expect(own.isOwn('b.md', file(3, 10))).toBe(true)
    expect(own.isOwn('b.md', file(9, 11))).toBe(false)
  })

  it('claims nothing at a moved file it could not see after the move', () => {
    const own = new OwnChanges(() => 0)
    own.movedFile('a.md', 'b.md', null)

    expect(own.isOwn('a.md', null)).toBe(true)
    expect(own.isOwn('b.md', file(3, 10))).toBe(false)
  })

  it('recognizes folders it created, but not what others put inside them', () => {
    const own = new OwnChanges(() => 0)
    own.createdFolder('notes')

    expect(own.isOwn('notes', dir)).toBe(true)
    expect(own.isOwn('notes', null)).toBe(false)
    expect(own.isOwn('notes/other.md', file(1, 1))).toBe(false)
  })

  it('lets the latest change to a path decide', () => {
    const own = new OwnChanges(() => 0)
    own.removed('notes')
    own.wrote('notes/a.md', { size: 1, mtime: 5 })

    expect(own.isOwn('notes/a.md', file(1, 5))).toBe(true)
    expect(own.isOwn('notes/a.md', null)).toBe(false)
  })

  it('forgets after a while, so a late outside change is never hidden for long', () => {
    let now = 0
    const own = new OwnChanges(() => now, 1000)
    own.wrote('a.md', { size: 1, mtime: 5 })
    own.removed('gone')

    now = 1001
    expect(own.isOwn('a.md', file(1, 5))).toBe(false)
    expect(own.isOwn('gone/x.md', null)).toBe(false)
  })

  it('keys paths without case or Unicode form, as the disk compares them', () => {
    const own = new OwnChanges(() => 0)
    own.wrote('Notas/Árvore.md', { size: 1, mtime: 5 })

    expect(own.isOwn('notas/árvore.md'.normalize('NFD'), file(1, 5))).toBe(true)
  })
})
