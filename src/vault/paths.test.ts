import { describe, expect, it } from 'vitest'
import { isVaultFsError } from '@/platform/types'
import { basename, dirname, isValidName, joinPath, normalizePath, pathKey } from './paths'

function rejection(input: string): unknown {
  try {
    normalizePath(input)
  } catch (error) {
    return error
  }
  return undefined
}

describe('normalizePath', () => {
  it('accepts ordinary relative paths and the root', () => {
    expect(normalizePath('')).toBe('')
    expect(normalizePath('notes/algoritmos/grafos.md')).toBe('notes/algoritmos/grafos.md')
    expect(normalizePath('.studydom/vault.json')).toBe('.studydom/vault.json')
    expect(normalizePath('daily/2026-12-01.md')).toBe('daily/2026-12-01.md')
    expect(normalizePath('notas com espaço/Árvore.md')).toBe('notas com espaço/Árvore.md')
  })

  it('normalizes to NFC so both Unicode forms name the same file', () => {
    const decomposed = 'notas/A\u0301rvore.md'
    const composed = 'notas/\u00c1rvore.md'
    expect(decomposed).not.toBe(composed)
    expect(normalizePath(decomposed)).toBe(composed)
  })

  it.each([
    ['parent segment', '../etc/passwd'],
    ['parent segment in the middle', 'notes/../../x.md'],
    ['current segment', './notes/a.md'],
    ['lone dot', '.'],
    ['lone dot-dot', '..'],
    ['absolute path', '/notes/a.md'],
    ['Windows drive', 'C:/notes/a.md'],
    ['backslash separator', 'notes\\a.md'],
    ['UNC-like path', '\\\\server\\share'],
    ['empty segment', 'notes//a.md'],
    ['trailing slash', 'notes/'],
    ['trailing dot', 'notes/a.'],
    ['trailing space', 'notes/a.md '],
    ['dot then space at the end of a folder', 'notes. /a.md'],
    ['reserved device name', 'CON'],
    ['reserved device name with extension', 'notes/con.md'],
    ['reserved device name in a folder', 'aux/a.md'],
    ['reserved serial port', 'COM1.txt'],
    ['reserved printer port', 'lpt9'],
    ['reserved superscript port', 'COM\u00b9.md'],
    ['NUL with a double extension', 'nul.tar.gz'],
    ['control character', 'notes/a\u0007.md'],
    ['newline', 'notes/a\n.md'],
    ['NUL byte', 'a\u0000b'],
    ['less-than', 'a<b.md'],
    ['greater-than', 'a>b.md'],
    ['colon', 'a:b.md'],
    ['double quote', 'a"b.md'],
    ['pipe', 'a|b.md'],
    ['question mark', 'a?.md'],
    ['asterisk', '*.md'],
    ['browser swap file', 'notes/a.md.crswap'],
  ])('rejects %s', (_label, input) => {
    const error = rejection(input)
    expect(isVaultFsError(error, 'invalid-path')).toBe(true)
  })

  it('keeps names that only look like reserved ones', () => {
    expect(normalizePath('CONSOLE.md')).toBe('CONSOLE.md')
    expect(normalizePath('COM10')).toBe('COM10')
    expect(normalizePath('LPT0.txt')).toBe('LPT0.txt')
    expect(normalizePath('notes/con-trole.md')).toBe('notes/con-trole.md')
    expect(normalizePath('.hidden')).toBe('.hidden')
    expect(normalizePath('...md')).toBe('...md')
    expect(normalizePath(' leading space.md')).toBe(' leading space.md')
  })
})

describe('isValidName', () => {
  it('judges a single name, never a path', () => {
    expect(isValidName('grafos.md')).toBe(true)
    expect(isValidName('')).toBe(false)
    expect(isValidName('a/b')).toBe(false)
    expect(isValidName('..')).toBe(false)
    expect(isValidName('PRN.txt')).toBe(false)
    expect(isValidName('nota.')).toBe(false)
  })
})

describe('pathKey', () => {
  it('collides for paths that differ only by case', () => {
    expect(pathKey('Notas/Árvore.md')).toBe(pathKey('notas/Árvore.md'))
    expect(pathKey('NOTAS/ÁRVORE.MD')).toBe(pathKey('notas/árvore.md'))
  })

  it('collides for paths that differ only by Unicode form', () => {
    expect(pathKey('notas/A\u0301rvore.md')).toBe(pathKey('notas/\u00c1rvore.md'))
  })

  it('keeps different names apart', () => {
    expect(pathKey('notas/a.md')).not.toBe(pathKey('notas/b.md'))
    expect(pathKey('a/b.md')).not.toBe(pathKey('a-b.md'))
  })
})

describe('joinPath, dirname and basename', () => {
  it('join path pieces, skipping the root', () => {
    expect(joinPath('', 'notes', 'a.md')).toBe('notes/a.md')
    expect(joinPath('notes/algoritmos', 'grafos.md')).toBe('notes/algoritmos/grafos.md')
    expect(joinPath()).toBe('')
  })

  it('validate the joined path', () => {
    expect(isVaultFsError(captureJoin('notes', '..'), 'invalid-path')).toBe(true)
  })

  it('split a path into its folder and name', () => {
    expect(dirname('notes/algoritmos/grafos.md')).toBe('notes/algoritmos')
    expect(dirname('grafos.md')).toBe('')
    expect(dirname('')).toBe('')
    expect(basename('notes/algoritmos/grafos.md')).toBe('grafos.md')
    expect(basename('grafos.md')).toBe('grafos.md')
    expect(basename('')).toBe('')
  })
})

function captureJoin(...parts: string[]): unknown {
  try {
    joinPath(...parts)
  } catch (error) {
    return error
  }
  return undefined
}
