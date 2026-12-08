import { describe, expect, it } from 'vitest'
import { isVaultFsError } from '@/platform/types'
import { fromSystemPath, isSystemClutter, toSystemPath } from './disk-paths'

describe('vault paths on a Windows disk', () => {
  const root = 'C:\\Users\\Ana\\Google Drive\\Estudos'

  it('joins a vault path under the folder with the system separator', () => {
    expect(toSystemPath(root, 'notes/grafos/bfs.md', '\\')).toBe(`${root}\\notes\\grafos\\bfs.md`)
    expect(toSystemPath(root, '', '\\')).toBe(root)
    expect(toSystemPath(`${root}\\`, 'a.md', '\\')).toBe(`${root}\\a.md`)
  })

  it.each([
    '../escape.md',
    'notes/../../escape.md',
    '/absolute.md',
    'C:/Windows/win.ini',
    'notes\\back.md',
    '\\\\server\\share\\x.md',
    'CON.md',
    'notes/./a.md',
  ])('refuses %s before it reaches the disk', (path) => {
    let error: unknown
    try {
      toSystemPath(root, path, '\\')
    } catch (caught) {
      error = caught
    }
    expect(isVaultFsError(error, 'invalid-path')).toBe(true)
  })

  it('turns a path the watcher reports back into a vault path', () => {
    expect(fromSystemPath(root, `${root}\\notes\\a.md`, '\\')).toBe('notes/a.md')
    expect(fromSystemPath(root, root, '\\')).toBe('')
    expect(fromSystemPath(`${root}\\`, `${root}\\a.md`, '\\')).toBe('a.md')
  })

  it('compares the folder part without case, as Windows does', () => {
    expect(fromSystemPath(root, `${root.toUpperCase()}\\a.md`, '\\')).toBe('a.md')
  })

  it('gives names in NFC, whatever form the disk keeps', () => {
    expect(fromSystemPath(root, `${root}\\${'Árvore.md'.normalize('NFD')}`, '\\')).toBe('Árvore.md')
  })

  it('leaves out what is not part of the vault', () => {
    expect(fromSystemPath(root, 'C:\\Users\\Ana\\other.md', '\\')).toBeNull()
    expect(fromSystemPath(root, `${root} 2\\a.md`, '\\')).toBeNull()
    expect(fromSystemPath(root, `${root}\\.a.md.01JF.crswap`, '\\')).toBeNull()
    expect(fromSystemPath(root, `${root}\\notes\\bad:name.md`, '\\')).toBeNull()
  })
})

describe('vault paths on a POSIX disk', () => {
  it('uses forward slashes', () => {
    expect(toSystemPath('/home/ana/estudos', 'notes/a.md', '/')).toBe(
      '/home/ana/estudos/notes/a.md',
    )
    expect(fromSystemPath('/home/ana/estudos', '/home/ana/estudos/notes/a.md', '/')).toBe(
      'notes/a.md',
    )
    expect(fromSystemPath('/home/ana/estudos', '/HOME/ana/estudos/notes/a.md', '/')).toBeNull()
  })
})

describe('vault paths on a Mac disk', () => {
  const root = '/Users/ana/Library/CloudStorage/GoogleDrive-ana@example.com/Meu Drive/Avançado'

  it('finds the folder whatever Unicode form the watcher reports it in', () => {
    const decomposed = root.normalize('NFD')
    expect(fromSystemPath(root, `${decomposed}/notes/a.md`, '/')).toBe('notes/a.md')
    expect(fromSystemPath(decomposed, `${root}/notes/${'Árvore.md'.normalize('NFD')}`, '/')).toBe(
      'notes/Árvore.md',
    )
  })

  it('leaves out the files macOS makes in folders by itself', () => {
    for (const name of ['.DS_Store', '.localized', '._a.md', 'Icon\r']) {
      expect(fromSystemPath(root, `${root}/notes/${name}`, '/')).toBeNull()
    }
    expect(fromSystemPath(root, `${root}/notes/.studydom-like.md`, '/')).toBe(
      'notes/.studydom-like.md',
    )
  })
})

describe('files the systems make in folders by themselves', () => {
  it.each([
    'desktop.ini',
    'Thumbs.db',
    '.DS_Store',
    '.ds_store',
    '.localized',
    '._Árvore.md',
    'Icon\r',
  ])('%s is not part of the vault', (name) => {
    expect(isSystemClutter(name)).toBe(true)
  })

  it.each(['a.md', '.studydom', 'Icon.md', '_a.md', '.config'])('%s is', (name) => {
    expect(isSystemClutter(name)).toBe(false)
  })
})
