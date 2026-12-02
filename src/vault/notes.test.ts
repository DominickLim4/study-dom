import { decodeTime } from 'ulid'
import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import type { VaultFS } from '@/platform/types'
import {
  createNote,
  dailyNotePath,
  frontmatterYaml,
  joinFrontmatter,
  keepBoth,
  openDailyNote,
  readNote,
  saveNoteBody,
  splitFrontmatter,
  type NoteFile,
} from './notes'
import { applyFrontmatterEdits } from './frontmatter-edit'
import { expectUntouched, files, twoTabs, withHooks } from './testing/fs-helpers'
import { compose, seededRandom } from './testing/random'

const BOM = '\uFEFF'
const now = new Date('2026-12-01T22:10:03.120Z')

async function noteWith(
  text: string,
  path = 'notes/a.md',
): Promise<{ fs: VaultFS; note: NoteFile }> {
  const fs = createMemoryVaultFS()
  await fs.write(path, text)
  return { fs, note: await readNote(fs, path) }
}

describe('splitFrontmatter and joinFrontmatter', () => {
  it.each<[string, string, string | null, string]>([
    ['no frontmatter', 'texto\n', null, 'texto\n'],
    ['empty file', '', null, ''],
    ['LF', '---\nid: 1\n---\ncorpo\n', '---\nid: 1\n---\n', 'corpo\n'],
    ['CRLF', '---\r\nid: 1\r\n---\r\ncorpo\r\n', '---\r\nid: 1\r\n---\r\n', 'corpo\r\n'],
    ['BOM before frontmatter', `${BOM}---\nid: 1\n---\ncorpo`, `${BOM}---\nid: 1\n---\n`, 'corpo'],
    ['BOM without frontmatter', `${BOM}corpo\n`, null, `${BOM}corpo\n`],
    ['empty frontmatter block', '---\n---\ncorpo', '---\n---\n', 'corpo'],
    [
      'delimiters later in the body',
      '---\na: 1\n---\ntexto\n---\nmais\n---\n',
      '---\na: 1\n---\n',
      'texto\n---\nmais\n---\n',
    ],
    [
      'a rule that does not start the file',
      'texto\n---\nmais\n---\n',
      null,
      'texto\n---\nmais\n---\n',
    ],
    ['only frontmatter', '---\na: 1\n---\n', '---\na: 1\n---\n', ''],
    ['only frontmatter, no final line break', '---\na: 1\n---', '---\na: 1\n---', ''],
    ['only frontmatter, CR at the very end', '---\na: 1\n---\r', '---\na: 1\n---\r', ''],
    ['unterminated block', '---\na: 1\ncorpo\n', null, '---\na: 1\ncorpo\n'],
    ['lone opening delimiter', '---', null, '---'],
    ['opening delimiter and line break', '---\n', null, '---\n'],
    ['opening delimiter with trailing space', '--- \na\n---\n', null, '--- \na\n---\n'],
    ['closing delimiter with trailing space', '---\na\n--- \n', null, '---\na\n--- \n'],
    ['four dashes do not close', '---\na\n----\n', null, '---\na\n----\n'],
    ['CR-only line endings', '---\ra\r---\r', null, '---\ra\r---\r'],
    [
      'no line break after the body',
      '---\na: 1\n---\nsem quebra',
      '---\na: 1\n---\n',
      'sem quebra',
    ],
  ])('%s', (_name, text, frontmatterRaw, body) => {
    expect(splitFrontmatter(text)).toEqual({ frontmatterRaw, body })
    expect(joinFrontmatter(frontmatterRaw, body)).toBe(text)
  })

  it('joins back exactly what it split, for generated files', () => {
    const random = seededRandom(1201)
    const fragments = [
      '---',
      '---',
      '\n',
      '\n',
      '\r\n',
      '\r',
      BOM,
      'a',
      ' ',
      'id: 1',
      '- x',
      '...',
      '----',
      '--- ',
      '\t',
      'ç',
      '😀',
    ]
    for (let run = 0; run < 5000; run++) {
      const text = compose(random, fragments, 14)
      const { frontmatterRaw, body } = splitFrontmatter(text)
      expect(joinFrontmatter(frontmatterRaw, body), JSON.stringify(text)).toBe(text)
      if (frontmatterRaw !== null) {
        expect(frontmatterRaw.replace(BOM, '').startsWith('---')).toBe(true)
        expect(frontmatterYaml(frontmatterRaw)).not.toBeNull()
      }
    }
  })

  it('puts a line break after a frontmatter that has none before a body', () => {
    const text = joinFrontmatter('---\na: 1\n---', 'corpo\n')

    expect(text).toBe('---\na: 1\n---\ncorpo\n')
    expect(splitFrontmatter(text)).toEqual({ frontmatterRaw: '---\na: 1\n---\n', body: 'corpo\n' })
    expect(joinFrontmatter('---\na: 1\n---\r', 'x')).toBe('---\na: 1\n---\r\nx')
    expect(joinFrontmatter('---\na: 1\n---', '')).toBe('---\na: 1\n---')
    expect(joinFrontmatter(null, 'x')).toBe('x')
  })
})

describe('frontmatterYaml', () => {
  it('returns the text between the delimiters', () => {
    expect(frontmatterYaml('---\nid: 1\ncreated: x\n---\n')).toBe('id: 1\ncreated: x\n')
    expect(frontmatterYaml('---\r\nid: 1\r\n---\r\n')).toBe('id: 1\r\n')
    expect(frontmatterYaml(`${BOM}---\nid: 1\n---`)).toBe('id: 1\n')
    expect(frontmatterYaml('---\n---\n')).toBe('')
  })

  it('returns null for text that is not a frontmatter block', () => {
    expect(frontmatterYaml('corpo')).toBeNull()
    expect(frontmatterYaml('---\nsem fim\n')).toBeNull()
    expect(frontmatterYaml('---\na: 1\n---\ncorpo')).toBeNull()
  })
})

describe('readNote', () => {
  it('splits the file and returns the stat it was read with', async () => {
    const fs = createMemoryVaultFS()
    const stat = await fs.write('notes/Árvore.md', '---\nid: 1\n---\n# Árvore\n')

    expect(await readNote(fs, 'notes/Árvore.md')).toEqual({
      path: 'notes/Árvore.md',
      frontmatterRaw: '---\nid: 1\n---\n',
      body: '# Árvore\n',
      stat,
    })
  })

  it('never writes (restriction 11), whatever the file looks like', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('crlf.md', '---\r\na: 1\r\n---\r\nlinha\r\n')
    await fs.write('sem-quebra.md', 'sem quebra no fim')
    await fs.write('bom.md', `${BOM}texto`)

    await expectUntouched(fs, async () => {
      await readNote(fs, 'crlf.md')
      await readNote(fs, 'sem-quebra.md')
      await readNote(fs, 'bom.md')
    })
  })

  it('throws not-found for a missing note', async () => {
    await expectVaultFsError(readNote(createMemoryVaultFS(), 'nada.md'), 'not-found')
  })
})

describe('createNote', () => {
  it('creates the note with an id and a creation time, LF and one final line break', async () => {
    const fs = createMemoryVaultFS()

    const note = await createNote(fs, 'notes', 'Grafos', now)

    expect(note.path).toBe('notes/Grafos.md')
    expect(note.body).toBe('')
    const text = (await fs.readText(note.path)).text
    expect(text).toMatch(
      /^---\nid: [0-9A-HJKMNP-TV-Z]{26}\ncreated: 2026-12-01T22:10:03\.120Z\n---\n$/u,
    )
    const id = /id: (\S+)/u.exec(text)?.[1] ?? ''
    expect(decodeTime(id)).toBe(now.getTime())
    expect(note).toEqual(await readNote(fs, note.path))
  })

  it('gives each note its own id', async () => {
    const fs = createMemoryVaultFS()
    const a = await createNote(fs, '', 'A', now)
    const b = await createNote(fs, '', 'B', now)

    expect(a.frontmatterRaw).not.toBe(b.frontmatterRaw)
  })

  it('numbers untitled notes: Sem título, Sem título 2…', async () => {
    const fs = createMemoryVaultFS()

    const paths = []
    for (let index = 0; index < 3; index++)
      paths.push((await createNote(fs, 'notes', '', now)).path)

    expect(paths).toEqual(['notes/Sem título.md', 'notes/Sem título 2.md', 'notes/Sem título 3.md'])
  })

  it('numbers a title that is taken, whatever the case of the existing name', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('grafos.md', 'existente')

    expect((await createNote(fs, '', 'Grafos', now)).path).toBe('Grafos 2.md')
    expect((await fs.readText('grafos.md')).text).toBe('existente')
  })

  it('turns the title into a valid file name', async () => {
    const fs = createMemoryVaultFS()

    expect((await createNote(fs, 'notes', 'Aula 1: grafos?', now)).path).toBe(
      'notes/Aula 1 grafos.md',
    )
  })

  it('refuses a title with no usable character, writing nothing', async () => {
    const fs = createMemoryVaultFS()

    await expectUntouched(fs, () =>
      expectVaultFsError(createNote(fs, '', '???', now), 'invalid-path'),
    )
  })

  it('refuses to create a note inside the metadata folder', async () => {
    const fs = createMemoryVaultFS()

    await expectUntouched(fs, () =>
      expectVaultFsError(createNote(fs, '.studydom/trash', 'x', now), 'invalid-path'),
    )
  })

  it('never lets two tabs creating the same title at once share a file', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())

    const [a, b] = await Promise.all([createNote(tab1, '', '', now), createNote(tab2, '', '', now)])

    expect(new Set([a.path, b.path])).toEqual(new Set(['Sem título.md', 'Sem título 2.md']))
    expect(await readNote(tab1, a.path)).toEqual(a)
    expect(await readNote(tab1, b.path)).toEqual(b)
  })
})

describe('saveNoteBody', () => {
  it('writes the new body after the untouched frontmatter and returns the new stat', async () => {
    const { fs, note } = await noteWith('---\nid: 1\n---\nantes\n')

    const result = await saveNoteBody(fs, note, 'depois\n')

    const disk = await fs.readText(note.path)
    expect(disk.text).toBe('---\nid: 1\n---\ndepois\n')
    expect(result).toEqual({
      status: 'saved',
      stat: disk.stat,
      note: {
        path: note.path,
        frontmatterRaw: '---\nid: 1\n---\n',
        body: 'depois\n',
        stat: disk.stat,
      },
    })
  })

  it('keeps every byte of the frontmatter, even CRLF, a BOM and odd YAML (restriction 12)', async () => {
    const frontmatter = `${BOM}---\r\ntitle:   "x"   # comentário\r\ntags: [a,b]\r\n\r\n---\r\n`
    const { fs, note } = await noteWith(`${frontmatter}corpo antigo\r\n`)

    await saveNoteBody(fs, note, 'corpo novo\n')

    expect((await fs.readText(note.path)).text).toBe(`${frontmatter}corpo novo\n`)
  })

  it('writes the body with LF and exactly one final line break (restriction 14)', async () => {
    const { fs, note } = await noteWith('---\na: 1\n---\nx\n')

    await saveNoteBody(fs, note, 'linha 1\r\nlinha 2\rlinha 3\n\n\n')
    expect((await fs.readText(note.path)).text).toBe('---\na: 1\n---\nlinha 1\nlinha 2\nlinha 3\n')
  })

  it('writes an empty body as nothing after the frontmatter, and an empty note as an empty file', async () => {
    const withFrontmatter = await noteWith('---\na: 1\n---\nx\n')
    await saveNoteBody(withFrontmatter.fs, withFrontmatter.note, '\n\n')
    expect((await withFrontmatter.fs.readText('notes/a.md')).text).toBe('---\na: 1\n---\n')

    const plain = await noteWith('x\n')
    await saveNoteBody(plain.fs, plain.note, '')
    expect((await plain.fs.readText('notes/a.md')).text).toBe('')
  })

  it('separates the body from a frontmatter that ended the file', async () => {
    const { fs, note } = await noteWith('---\na: 1\n---')

    await saveNoteBody(fs, note, 'primeira linha')

    expect((await fs.readText(note.path)).text).toBe('---\na: 1\n---\nprimeira linha\n')
  })

  it('keeps a byte order mark the editor did not hand back', async () => {
    const { fs, note } = await noteWith(`${BOM}antes\n`)

    await saveNoteBody(fs, note, 'depois\n')
    expect((await fs.readText(note.path)).text).toBe(`${BOM}depois\n`)
  })

  it.each([
    ['LF', '---\na: 1\n---\ncorpo\n'],
    ['CRLF', '---\r\na: 1\r\n---\r\ncorpo\r\n'],
    ['no final line break', 'corpo sem quebra'],
    ['several final line breaks', 'corpo\n\n\n'],
    ['BOM', `${BOM}corpo`],
    ['empty', ''],
  ])('writes nothing when the body is the one read (%s)', async (_name, text) => {
    const { fs, note } = await noteWith(text)

    const result = await expectUntouched(fs, () => saveNoteBody(fs, note, note.body))

    expect(result).toEqual({ status: 'saved', stat: note.stat, note })
  })

  it('writes nothing when the normalized text is already what the file holds', async () => {
    const { fs, note } = await noteWith('---\na: 1\n---\ncorpo\n')

    const result = await expectUntouched(fs, () => saveNoteBody(fs, note, 'corpo'))
    expect(result).toMatchObject({ status: 'saved', stat: note.stat })
  })

  // Most of its time is waiting: expectUntouched gives late change events 10 ms, 300 times. The
  // default 5 s timeout is too close on a slower machine.
  it('for generated notes, writes nothing for the body read and keeps the frontmatter for any other', async () => {
    const random = seededRandom(2026)
    const frontmatters = [
      '---\nid: 1\n---\n',
      '---\r\nid: 1\r\ntags: [a, b]\r\n---\r\n',
      `${BOM}---\nid: 1\n---\n`,
      '---\n---\n',
      '---\nid: 1\n---',
    ]
    const fragments = ['texto', ' ', '\n', '\r\n', '\r', '---', '[[A]]', 'ç', '\n\n', '- x']
    for (let run = 0; run < 300; run++) {
      const frontmatter = frontmatters[run % frontmatters.length] ?? ''
      const original = frontmatter.endsWith('---')
        ? frontmatter
        : frontmatter + compose(random, fragments, 10)
      const { fs, note } = await noteWith(original)
      await expectUntouched(fs, () => saveNoteBody(fs, note, note.body))

      const body = compose(random, fragments, 10)
      await saveNoteBody(fs, note, body)
      const saved = await readNote(fs, note.path)
      const expectedBody = body.replace(/\r\n?/gu, '\n').replace(/\n+$/u, '')
      const context = JSON.stringify({ original, body })
      expect(saved.body, context).toBe(expectedBody === '' ? '' : `${expectedBody}\n`)
      expect(saved.frontmatterRaw, context).toBe(
        frontmatter.endsWith('---') && expectedBody !== '' ? `${frontmatter}\n` : frontmatter,
      )
    }
  }, 30_000)

  it('G2: the second of two tabs to save gets a conflict and the disk keeps the first text', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())
    await tab1.write('notes/a.md', '---\nid: 1\n---\nbase\n')
    const seen1 = await readNote(tab1, 'notes/a.md')
    const seen2 = await readNote(tab2, 'notes/a.md')

    const first = await saveNoteBody(tab1, seen1, 'texto da aba 1\n')
    const second = await expectUntouched(tab2, () => saveNoteBody(tab2, seen2, 'texto da aba 2\n'))

    expect(first.status).toBe('saved')
    const disk = await tab1.readText('notes/a.md')
    expect(disk.text).toBe('---\nid: 1\n---\ntexto da aba 1\n')
    expect(second).toEqual({
      status: 'conflict',
      current: {
        path: 'notes/a.md',
        frontmatterRaw: '---\nid: 1\n---\n',
        body: 'texto da aba 1\n',
        stat: disk.stat,
      },
    })
  })

  it('G2: a change of the same size in the same millisecond is still a conflict', async () => {
    const fs = createMemoryVaultFS({ now: () => 1_000 })
    await fs.write('a.md', 'aaaa\n')
    const seen = await readNote(fs, 'a.md')
    await fs.write('a.md', 'bbbb\n')

    const result = await saveNoteBody(fs, seen, 'cccc\n')

    expect(result.status).toBe('conflict')
    expect((await fs.readText('a.md')).text).toBe('bbbb\n')
  })

  it('reports saved, not conflict, when the other change already wrote this very text', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())
    await tab1.write('a.md', 'base\n')
    const seen1 = await readNote(tab1, 'a.md')
    const seen2 = await readNote(tab2, 'a.md')
    await saveNoteBody(tab1, seen1, 'mesmo texto\n')

    const result = await expectUntouched(tab2, () => saveNoteBody(tab2, seen2, 'mesmo texto'))

    const disk = await tab1.readText('a.md')
    expect(result).toEqual({
      status: 'saved',
      stat: disk.stat,
      note: { path: 'a.md', frontmatterRaw: null, body: 'mesmo texto\n', stat: disk.stat },
    })
  })

  it('reports missing, and writes nothing, when the note was deleted', async () => {
    const { fs, note } = await noteWith('x\n')
    await fs.remove(note.path)

    expect(await expectUntouched(fs, () => saveNoteBody(fs, note, 'texto não salvo'))).toEqual({
      status: 'missing',
    })
  })

  it('reports missing when the note was renamed away or a folder took its place', async () => {
    const renamed = await noteWith('x\n')
    await renamed.fs.rename('notes/a.md', 'notes/b.md')
    expect(await saveNoteBody(renamed.fs, renamed.note, 'y')).toEqual({ status: 'missing' })
    expect(await files(renamed.fs)).toEqual({ 'notes/b.md': 'x\n' })

    const replaced = await noteWith('x\n')
    await replaced.fs.remove('notes/a.md')
    await replaced.fs.write('notes/a.md/inside.md', 'z')
    expect(await saveNoteBody(replaced.fs, replaced.note, 'y')).toEqual({ status: 'missing' })

    const blocked = await noteWith('x\n')
    await blocked.fs.remove('notes')
    await blocked.fs.write('notes', 'a file where the folder was')
    expect(await saveNoteBody(blocked.fs, blocked.note, 'y')).toEqual({ status: 'missing' })
  })

  it('passes on storage errors other than a change on disk', async () => {
    const { fs: base, note } = await noteWith('x\n')
    const fs = withHooks(base, {
      beforeWrite: () => Promise.reject(new Error('quota')),
    })

    await expect(saveNoteBody(fs, note, 'y')).rejects.toThrow('quota')
  })
})

describe('saveNoteBody with frontmatter edits', () => {
  const fonts = (value: string | null) => (text: string) =>
    applyFrontmatterEdits(text, new Map([['font-title', value]])).text

  it('changes only the key line: the CRLF body and every other byte stay as they were', async () => {
    const text = `${BOM}---\r\nid: 1\r\ntags: [a, "b"] # c\r\n---\r\n# T\r\n\r\n_x_  \r\n\r\n\r\n`
    const { fs, note } = await noteWith(text)

    const result = await saveNoteBody(fs, note, note.body, fonts('fraunces'))

    const disk = await fs.readText(note.path)
    expect(disk.text).toBe(
      `${BOM}---\r\nid: 1\r\ntags: [a, "b"] # c\r\nfont-title: fraunces\r\n---\r\n# T\r\n\r\n_x_  \r\n\r\n\r\n`,
    )
    expect(result.status === 'saved' && result.note.body).toBe(note.body)
  })

  it('adds a frontmatter to a note without one and removes it again', async () => {
    const { fs, note } = await noteWith('corpo\r\n')

    const added = await saveNoteBody(fs, note, note.body, fonts('jost'))
    expect((await fs.readText(note.path)).text).toBe('---\r\nfont-title: jost\r\n---\r\ncorpo\r\n')
    if (added.status !== 'saved') throw new Error('not saved')

    await saveNoteBody(fs, added.note, added.note.body, fonts(null))
    expect((await fs.readText(note.path)).text).toBe('corpo\r\n')
  })

  it('writes the edited body and the key in one write', async () => {
    const { fs, note } = await noteWith('---\nid: 1\n---\nantes\n')

    await saveNoteBody(fs, note, 'depois', fonts('newsreader'))

    expect((await fs.readText(note.path)).text).toBe(
      '---\nid: 1\nfont-title: newsreader\n---\ndepois\n',
    )
  })

  it('writes nothing when the key already holds the value', async () => {
    const { fs, note } = await noteWith('---\nfont-title: jost\n---\nx\n')

    const result = await expectUntouched(fs, () => saveNoteBody(fs, note, note.body, fonts('jost')))
    expect(result).toEqual({ status: 'saved', stat: note.stat, note })
  })

  it('skips an edit the frontmatter refuses, writing nothing for it', async () => {
    const { fs, note } = await noteWith('---\n{id: 1}\n---\nx\n')

    await expectUntouched(fs, () => saveNoteBody(fs, note, note.body, fonts('jost')))
  })

  it('is a conflict, writing nothing, when the file changed meanwhile', async () => {
    const { fs, note } = await noteWith('---\nid: 1\n---\nx\n')
    await fs.write(note.path, '---\nid: 1\n---\nde fora\n')

    const result = await expectUntouched(fs, () => saveNoteBody(fs, note, note.body, fonts('jost')))
    expect(result.status).toBe('conflict')
  })
})

describe('keepBoth', () => {
  const local = new Date(2026, 11, 1, 14, 30, 59)

  it('writes the local version beside the original, which stays as it was', async () => {
    const { fs, note } = await noteWith('---\nid: 1\n---\nlocal antigo\n', 'notas/Grafos.md')
    await fs.write('notas/Grafos.md', '---\nid: 1\n---\nversão de fora\n')

    const copy = await keepBoth(fs, note, 'minha versão', local)

    expect(copy.path).toBe('notas/Grafos (conflito 2026-12-01 1430).md')
    expect(await files(fs)).toEqual({
      'notas/Grafos.md': '---\nid: 1\n---\nversão de fora\n',
      'notas/Grafos (conflito 2026-12-01 1430).md': '---\nid: 1\n---\nminha versão\n',
    })
    expect(copy).toEqual(await readNote(fs, copy.path))
  })

  it('numbers a second copy made in the same minute', async () => {
    const { fs, note } = await noteWith('a\n', 'Grafos.md')

    await keepBoth(fs, note, 'primeira', local)
    const second = await keepBoth(fs, note, 'segunda', local)

    expect(second.path).toBe('Grafos (conflito 2026-12-01 1430) 2.md')
    expect((await fs.readText(second.path)).text).toBe('segunda\n')
  })

  it('saves the text of a note that was deleted, recreating its folder', async () => {
    const { fs, note } = await noteWith('a\n', 'pasta/Grafos.md')
    await fs.remove('pasta')

    const copy = await keepBoth(fs, note, 'texto que não pode sumir', local)

    expect(await files(fs)).toEqual({ [copy.path]: 'texto que não pode sumir\n' })
    expect(copy.path).toBe('pasta/Grafos (conflito 2026-12-01 1430).md')
  })

  it('carries frontmatter edits into the copy (whose body is written as the editor writes it)', async () => {
    const { fs, note } = await noteWith('---\r\nid: 1\r\n---\r\na\r\n', 'A.md')

    const copy = await keepBoth(
      fs,
      note,
      note.body,
      local,
      (text) => applyFrontmatterEdits(text, new Map([['font-text', 'jost']])).text,
    )

    expect((await fs.readText(copy.path)).text).toBe(
      '---\r\nid: 1\r\nfont-text: jost\r\n---\r\na\n',
    )
  })

  it('pads month, day, hours and minutes', async () => {
    const { fs, note } = await noteWith('a\n', 'A.md')

    const copy = await keepBoth(fs, note, 'b', new Date(2027, 0, 5, 3, 7))
    expect(copy.path).toBe('A (conflito 2027-01-05 0307).md')
  })
})

describe('dailyNotePath', () => {
  it('uses the local date', () => {
    expect(dailyNotePath(new Date(2026, 11, 1, 23, 59, 59))).toBe('daily/2026-12-01.md')
    expect(dailyNotePath(new Date(2026, 0, 5, 0, 0, 0))).toBe('daily/2026-01-05.md')
    expect(dailyNotePath(new Date('2026-07-09T00:30:00'))).toBe('daily/2026-07-09.md')
  })
})

describe('openDailyNote', () => {
  const day = new Date(2026, 11, 1, 9, 0)

  it('creates the note of the day with an id when it does not exist', async () => {
    const fs = createMemoryVaultFS()

    const note = await openDailyNote(fs, day, now)

    expect(note.path).toBe('daily/2026-12-01.md')
    expect(note.body).toBe('')
    expect(note.frontmatterRaw).toMatch(
      /^---\nid: \S{26}\ncreated: 2026-12-01T22:10:03\.120Z\n---\n$/u,
    )
    expect(note).toEqual(await readNote(fs, note.path))
  })

  it('opens an existing note of the day without writing', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('daily/2026-12-01.md', 'já escrita\n')

    const note = await expectUntouched(fs, () => openDailyNote(fs, day, now))
    expect(note.body).toBe('já escrita\n')
  })

  it('from two tabs at once, ends with one file and both holding its current content', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())

    const [a, b] = await Promise.all([openDailyNote(tab1, day, now), openDailyNote(tab2, day, now)])

    expect(Object.keys(await files(tab1))).toEqual(['daily/2026-12-01.md'])
    const current = await readNote(tab1, 'daily/2026-12-01.md')
    expect(a).toEqual(current)
    expect(b).toEqual(current)
  })

  it('fails without writing when a folder has the name of the note', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('daily/2026-12-01.md/x.md', 'x')

    await expectUntouched(fs, () => expectVaultFsError(openDailyNote(fs, day, now), 'not-found'))
  })
})
