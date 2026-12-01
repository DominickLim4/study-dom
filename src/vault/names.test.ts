import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import {
  FOLDER_PLACEHOLDER,
  MAX_NAME_BYTES,
  attachmentFileName,
  createWithUniqueName,
  isFolderPlaceholder,
  isInMetaDir,
  isLinkableName,
  noteFileName,
  splitExtension,
} from './names'
import { isValidName } from './paths'
import { withHooks } from './testing/fs-helpers'
import { compose, seededRandom } from './testing/random'

const utf8 = new TextEncoder()
const bytes = (text: string) => utf8.encode(text).length

describe('noteFileName', () => {
  it('keeps an ordinary title as it is', () => {
    expect(noteFileName('Grafos')).toBe('Grafos.md')
    expect(noteFileName('Árvore de decisão — ação 🌳')).toBe('Árvore de decisão — ação 🌳.md')
    expect(noteFileName('v1.2 notas')).toBe('v1.2 notas.md')
  })

  it.each([
    ['Aula 1: grafos', 'Aula 1 grafos.md'],
    ['C/C++', 'C C++.md'],
    ['E/S?', 'E S.md'],
    ['<div> e "aspas"', 'div e aspas.md'],
    ['a\\b*c', 'a b c.md'],
    ['a|b', 'a b.md'],
  ])('replaces characters a file name cannot hold: %s', (title, name) => {
    expect(noteFileName(title)).toBe(name)
  })

  it.each([
    ['C# básico', 'C básico.md'],
    ['[[x]]', 'x.md'],
    ['a^b', 'a b.md'],
  ])('replaces characters that would break a wikilink to the note: %s', (title, name) => {
    expect(noteFileName(title)).toBe(name)
  })

  it('turns line breaks, tabs and runs of spaces into single spaces and trims the ends', () => {
    expect(noteFileName('  linha\nquebrada\r\n\tcom   tab  ')).toBe('linha quebrada com tab.md')
  })

  it('drops trailing dots and leading dots, which would make the file invalid or hidden', () => {
    expect(noteFileName('notas.')).toBe('notas.md')
    expect(noteFileName('notas...')).toBe('notas.md')
    expect(noteFileName('.NET')).toBe('NET.md')
    expect(noteFileName('. . a . .')).toBe('a.md')
  })

  it('gives an empty title the untitled name', () => {
    expect(noteFileName('')).toBe('Sem título.md')
    expect(noteFileName('   \n\t ')).toBe('Sem título.md')
  })

  it('refuses a title with text but no usable character, instead of dropping it silently', () => {
    expect(noteFileName('???')).toBeNull()
    expect(noteFileName('...')).toBeNull()
    expect(noteFileName('/:*')).toBeNull()
  })

  it('keeps names reserved by Windows usable', () => {
    expect(noteFileName('CON')).toBe('CON_.md')
    expect(noteFileName('com1')).toBe('com1_.md')
    expect(noteFileName('aux. de estudo')).toBe('aux_. de estudo.md')
    expect(noteFileName('Console')).toBe('Console.md')
  })

  it('stores the name in NFC', () => {
    expect(noteFileName('Árvore')).toBe('Árvore.md')
  })

  it('shortens a very long title at a character boundary', () => {
    const ascii = noteFileName('a'.repeat(400)) ?? ''
    expect(bytes(ascii)).toBeLessThanOrEqual(MAX_NAME_BYTES)
    expect(ascii.startsWith('a'.repeat(150))).toBe(true)

    const emoji = noteFileName('😀'.repeat(200)) ?? ''
    expect(bytes(emoji)).toBeLessThanOrEqual(MAX_NAME_BYTES)
    expect(emoji.replace(/😀/gu, '')).toBe('.md')

    const accented = noteFileName(`${'ã'.repeat(150)}. fim`) ?? ''
    expect(bytes(accented)).toBeLessThanOrEqual(MAX_NAME_BYTES)
    expect(accented).toMatch(/^ã+\.md$/u)
  })

  it('always produces a valid, linkable name (generated titles)', () => {
    const random = seededRandom(20261201)
    const fragments = [
      'a',
      'Z',
      ' ',
      '.',
      '..',
      '#',
      '^',
      '[',
      ']',
      '|',
      '/',
      '\\',
      ':',
      '?',
      '*',
      '"',
      '<',
      '>',
      '\n',
      '\t',
      '\u0000',
      '\u001f',
      'CON',
      'aux',
      'lpt1',
      'ç',
      'Á',
      '😀',
      '.crswap',
      '-',
    ]
    for (let run = 0; run < 3000; run++) {
      const title = compose(random, fragments, 12)
      const name = noteFileName(title)
      if (name === null) {
        expect(title.trim()).not.toBe('')
        continue
      }
      expect(isValidName(name), JSON.stringify({ title, name })).toBe(true)
      expect(isLinkableName(name), JSON.stringify({ title, name })).toBe(true)
      expect(name.endsWith('.md')).toBe(true)
      expect(name).toBe(name.normalize('NFC'))
    }
  })
})

describe('attachmentFileName', () => {
  it('keeps a usable name and its extension as they are', () => {
    expect(attachmentFileName('foto.png')).toBe('foto.png')
    expect(attachmentFileName('Captura 2026-12-01 às 10.00.00.PNG')).toBe(
      'Captura 2026-12-01 às 10.00.00.PNG',
    )
    expect(attachmentFileName('LICENSE')).toBe('LICENSE')
  })

  it('makes other names usable as files and as embeds', () => {
    expect(attachmentFileName('foto:1.png')).toBe('foto 1.png')
    expect(attachmentFileName('diagrama #2.excalidraw')).toBe('diagrama 2.excalidraw')
    expect(attachmentFileName('CON.txt')).toBe('CON_.txt')
    expect(attachmentFileName('a.p?g')).toBe('a.pg')
    expect(attachmentFileName('a.crswap')).toBe('a')
    expect(attachmentFileName('dir/sub/foto.png')).toBe('dir sub foto.png')
  })

  it('names a file without a usable name after its kind', () => {
    expect(attachmentFileName('')).toBe('anexo')
    expect(attachmentFileName('???.png')).toBe('anexo.png')
    expect(attachmentFileName('.png')).toBe('png')
  })
})

describe('splitExtension', () => {
  it('splits at the last dot that is not the first character', () => {
    expect(splitExtension('a.md')).toEqual({ stem: 'a', ext: '.md' })
    expect(splitExtension('a.b.png')).toEqual({ stem: 'a.b', ext: '.png' })
    expect(splitExtension('.keep')).toEqual({ stem: '.keep', ext: '' })
    expect(splitExtension('sem-extensao')).toEqual({ stem: 'sem-extensao', ext: '' })
  })
})

describe('reserved places and names', () => {
  it('recognizes the metadata folder and anything inside it, whatever the case', () => {
    expect(isInMetaDir('.studydom')).toBe(true)
    expect(isInMetaDir('.studydom/trash/x')).toBe(true)
    expect(isInMetaDir('.StudyDom/vault.json')).toBe(true)
    expect(isInMetaDir('.studydom-notas/a.md')).toBe(false)
    expect(isInMetaDir('notes/.studydom')).toBe(false)
  })

  it('recognizes folder placeholders by name only', () => {
    expect(FOLDER_PLACEHOLDER).toBe('.keep')
    expect(isValidName(FOLDER_PLACEHOLDER)).toBe(true)
    expect(isFolderPlaceholder('pasta/.keep')).toBe(true)
    expect(isFolderPlaceholder('.keep')).toBe(true)
    expect(isFolderPlaceholder('pasta/keep.md')).toBe(false)
    expect(isFolderPlaceholder('pasta/.keep.md')).toBe(false)
  })

  it('tells which names a wikilink can point to', () => {
    expect(isLinkableName('Grafos.md')).toBe(true)
    expect(isLinkableName('C#.md')).toBe(false)
    expect(isLinkableName('a^b.md')).toBe(false)
    expect(isLinkableName('[a].md')).toBe(false)
    expect(isLinkableName('a|b')).toBe(false)
  })
})

const create = (fs: VaultFS) => (path: VaultPath) =>
  fs.write(path, 'x', { ifUnchanged: null }).then(() => path)

describe('createWithUniqueName', () => {
  it('uses the name itself when it is free, in a folder that may not exist yet', async () => {
    const fs = createMemoryVaultFS()

    expect(
      await createWithUniqueName(fs, 'notes/novas', { stem: 'A', ext: '.md' }, create(fs)),
    ).toBe('notes/novas/A.md')
  })

  it('numbers the name while it is taken, including by a name that differs only by case', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/nota.md', 'x')
    await fs.write('notes/Nota 2.md', 'x')

    expect(await createWithUniqueName(fs, 'notes', { stem: 'Nota', ext: '.md' }, create(fs))).toBe(
      'notes/Nota 3.md',
    )
  })

  it('numbers folders without treating a dot as an extension', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('v1.2/a.md', 'x')

    const path = await createWithUniqueName(fs, '', { stem: 'v1.2', ext: '' }, (candidate) =>
      fs.write(`${candidate}/b.md`, 'x', { ifUnchanged: null }).then(() => candidate),
    )
    expect(path).toBe('v1.2 2')
  })

  it('moves on when another writer takes a name between the listing and the write', async () => {
    const base = createMemoryVaultFS()
    let raced = false
    const fs = withHooks(base, {
      beforeWrite: async (path) => {
        if (!raced && path === 'Sem título.md') {
          raced = true
          await base.write('Sem título.md', 'from the other tab', { ifUnchanged: null })
        }
      },
    })

    expect(await createWithUniqueName(fs, '', { stem: 'Sem título', ext: '.md' }, create(fs))).toBe(
      'Sem título 2.md',
    )
    expect((await base.readText('Sem título.md')).text).toBe('from the other tab')
  })

  it('does not retry when something other than the candidate is in the way', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes', 'a file where the folder should be')

    await expectVaultFsError(
      createWithUniqueName(fs, 'notes', { stem: 'A', ext: '.md' }, create(fs)),
      'exists',
    )
  })

  it('rethrows errors other than exists', async () => {
    const fs = createMemoryVaultFS()
    const failing = () => Promise.reject(new VaultFsError('quota', 'x'))

    await expectVaultFsError(
      createWithUniqueName(fs, '', { stem: 'A', ext: '.md' }, failing),
      'quota',
    )
  })

  it('gives up after many names refused one after another', async () => {
    const fs = createMemoryVaultFS()
    const alwaysTaken = (path: VaultPath) => Promise.reject(new VaultFsError('exists', path))

    await expectVaultFsError(
      createWithUniqueName(fs, '', { stem: 'A', ext: '.md' }, alwaysTaken),
      'exists',
    )
  })

  it('shortens a long stem so the numbered name still fits', async () => {
    const fs = createMemoryVaultFS()
    const stem = 'b'.repeat(MAX_NAME_BYTES - 3)
    await fs.write(`${stem}.md`, 'x')

    const path = await createWithUniqueName(fs, '', { stem, ext: '.md' }, create(fs))
    expect(bytes(path)).toBeLessThanOrEqual(MAX_NAME_BYTES)
    expect(path).toMatch(/^b+ 2\.md$/u)
  })

  it('keeps a label whole, shortening the stem before it', async () => {
    const fs = createMemoryVaultFS()
    const name = { stem: 'b'.repeat(MAX_NAME_BYTES - 3), label: ' (conflito x)', ext: '.md' }

    const first = await createWithUniqueName(fs, '', name, create(fs))
    const second = await createWithUniqueName(fs, '', name, create(fs))

    expect(bytes(first)).toBeLessThanOrEqual(MAX_NAME_BYTES)
    expect(first).toMatch(/^b+ \(conflito x\)\.md$/u)
    expect(bytes(second)).toBeLessThanOrEqual(MAX_NAME_BYTES)
    expect(second).toMatch(/^b+ \(conflito x\) 2\.md$/u)
  })
})
