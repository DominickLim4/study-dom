import { BookOpen, Code } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { resolveFolderIcon } from './folder-icons'

describe('the icon a folder is drawn with', () => {
  it('is the common icon of that name, before the catalog loads', () => {
    expect(resolveFolderIcon('book-open', null, false)).toBe(BookOpen)
  })

  it('waits for the catalog for any other name, and takes it from there', () => {
    expect(resolveFolderIcon('rocket', null, false)).toBe('pending')
    expect(resolveFolderIcon('rocket', new Map([['rocket', Code]]), false)).toBe(Code)
    expect(resolveFolderIcon('rocket', null, true)).toBeNull()
  })

  it('is the plain folder for a name of a built-in object property', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(resolveFolderIcon(name, new Map(), false)).toBeNull()
      expect(resolveFolderIcon(name, null, true)).toBeNull()
    }
  })

  it('is the plain folder for no choice or a name this version does not draw', () => {
    expect(resolveFolderIcon(null, null, false)).toBeNull()
    expect(resolveFolderIcon(undefined, new Map(), false)).toBeNull()
    expect(resolveFolderIcon('not-an-icon', new Map(), false)).toBeNull()
  })
})
