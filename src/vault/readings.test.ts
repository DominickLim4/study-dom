import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { expectUntouched, withHooks } from '@/vault/testing/fs-helpers'
import { splitFrontmatter } from './notes'
import {
  READING_DIR,
  READING_KINDS,
  READING_STATUSES,
  ReadingInputError,
  createReading,
  readingFacts,
  readingHost,
  readingInputProblems,
  readingText,
  safeReadingUrl,
  withReadingStatus,
  writeReadingStatus,
} from './readings'

const NOW = new Date(2026, 11, 6, 14, 30)
const ID = '01JEREADING00000000000000A'

describe('reading: the link', () => {
  it('keeps only http and https links, as written', () => {
    expect(safeReadingUrl('https://exemplo.com/artigo?x=1#parte')).toBe(
      'https://exemplo.com/artigo?x=1#parte',
    )
    expect(safeReadingUrl('  http://exemplo.com  ')).toBe('http://exemplo.com')
    expect(safeReadingUrl('HTTPS://Exemplo.com/A')).toBe('HTTPS://Exemplo.com/A')
  })

  it('refuses any other scheme, a relative link and what is not text', () => {
    for (const value of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'ftp://exemplo.com',
      'blob:https://exemplo.com/1',
      'about:blank',
      'mailto:a@b.c',
      '//exemplo.com/caminho',
      '/caminho',
      'exemplo.com',
      '',
      '   ',
      42,
      null,
      undefined,
      ['https://exemplo.com'],
      { href: 'https://exemplo.com' },
    ]) {
      expect(safeReadingUrl(value)).toBeNull()
    }
  })

  it('refuses spaces and control characters the browser would silently drop', () => {
    expect(safeReadingUrl('java\nscript:alert(1)')).toBeNull()
    expect(safeReadingUrl('https://exem\tplo.com')).toBeNull()
    expect(safeReadingUrl('https://exemplo.com/a b')).toBeNull()
    expect(safeReadingUrl('https://exemplo.com/\u0000')).toBeNull()
    expect(safeReadingUrl('\u0000javascript:alert(1)')).toBeNull()
  })

  // Format characters (Unicode Cf) are invisible: a right-to-left override turns
  // a link ending in '<U+202E>gpj.exe' into one that reads as '...exe.jpg', and a zero-width space
  // makes two links that look the same go to different places.
  const formatCharacters = ['\u202E', '\u200B', '\u200D', '\u2066', '\uFEFF', '\u00AD', '\u061C']

  it('refuses invisible format characters (Unicode Cf), anywhere in the link', () => {
    for (const character of formatCharacters) {
      const label = `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase()}`
      expect(safeReadingUrl(`https://exemplo.com/${character}gpj.exe`), label).toBeNull()
      expect(safeReadingUrl(`https://exem${character}plo.com/`), label).toBeNull()
      // At the very start: refused, or (U+FEFF, a space to trim()) trimmed away.
      expect(safeReadingUrl(`${character}https://exemplo.com/`) ?? '', label).not.toContain(
        character,
      )
    }
  })

  it('refuses a link that names a user before the host (it hides where it goes)', () => {
    expect(safeReadingUrl('https://banco.com@golpe.example/entrar')).toBeNull()
    expect(safeReadingUrl('https://user:senha@exemplo.com/')).toBeNull()
  })

  it('refuses a link too long to be one a person keeps', () => {
    expect(safeReadingUrl(`https://exemplo.com/${'a'.repeat(2100)}`)).toBeNull()
  })

  it('names the site a link goes to, without www', () => {
    expect(readingHost('https://www.exemplo.com/artigo')).toBe('exemplo.com')
    expect(readingHost('http://blog.exemplo.com:8080/x')).toBe('blog.exemplo.com')
  })
})

describe('reading: what the frontmatter says', () => {
  it('reads every field', () => {
    expect(
      readingFacts({
        type: 'reading',
        id: ID,
        title: '  Um   artigo  ',
        url: 'https://exemplo.com/a',
        kind: 'artigo',
        status: 'lendo',
        added: '2026-12-01',
      }),
    ).toEqual({
      id: ID,
      title: 'Um artigo',
      url: 'https://exemplo.com/a',
      kind: 'artigo',
      status: 'lendo',
      added: '2026-12-01',
      issues: [],
    })
  })

  it('is "quero" without a status; a missing link or kind is no problem', () => {
    expect(readingFacts({ type: 'reading' })).toEqual({ status: 'quero', issues: [] })
  })

  it('reads kinds and states with accents or capitals as the words they are', () => {
    const facts = readingFacts({ kind: 'Vídeo', status: 'LIDO' })
    expect(facts.kind).toBe('video')
    expect(facts.status).toBe('lido')
  })

  it('ignores a link that is not http(s), and says so', () => {
    const facts = readingFacts({ url: 'javascript:alert(1)' })
    expect(facts).not.toHaveProperty('url')
    expect(facts.issues).toEqual([{ field: 'url', message: 'not an http(s) link' }])
  })

  it('ignores a link with an invisible format character, and says so', () => {
    for (const url of ['https://exemplo.com/\u202Egpj.exe', 'https://exem\u200Bplo.com/']) {
      const facts = readingFacts({ url })
      expect(facts, url).not.toHaveProperty('url')
      expect(facts.issues).toEqual([{ field: 'url', message: 'not an http(s) link' }])
    }
  })

  it('reports a kind or a state it does not know, and keeps the state "quero"', () => {
    const facts = readingFacts({ kind: 'podcast', status: 'talvez', added: 'ontem' })
    expect(facts).not.toHaveProperty('kind')
    expect(facts.status).toBe('quero')
    expect(facts.issues.map((issue) => issue.field)).toEqual(['kind', 'status', 'added'])
  })

  it('takes a date the YAML library read as a date', () => {
    expect(readingFacts({ added: new Date('2026-11-30T00:00:00.000Z') }).added).toBe('2026-11-30')
  })
})

describe('reading: a new one', () => {
  it('has the kinds and states of the format, and its folder', () => {
    expect(READING_KINDS).toEqual(['artigo', 'video', 'livro', 'curso'])
    expect(READING_STATUSES).toEqual(['quero', 'lendo', 'lido'])
    expect(READING_DIR).toBe('reading')
  })

  it('needs a title, an http(s) link or none, and a kind it knows', () => {
    expect(readingInputProblems({ title: 'A', url: '', kind: 'livro' })).toEqual([])
    expect(readingInputProblems({ title: '  ', url: 'ftp://x', kind: 'podcast' })).toEqual([
      'title',
      'url',
      'kind',
    ])
    expect(
      readingInputProblems({ title: 'A', url: 'javascript:alert(1)', kind: 'artigo' }),
    ).toEqual(['url'])
  })

  it('writes the fields as one line each, the title and link as text', () => {
    const text = readingText(
      { title: 'Grafos: "o básico"', url: 'https://exemplo.com/g', kind: 'video' },
      { id: ID, now: NOW },
    )
    expect(text).toBe(
      [
        '---',
        'type: reading',
        `id: ${ID}`,
        'title: "Grafos: \\"o básico\\""',
        'url: "https://exemplo.com/g"',
        'kind: video',
        'status: quero',
        'added: 2026-12-06',
        '---',
        '',
      ].join('\n'),
    )
  })

  it('leaves out an empty link', () => {
    const text = readingText({ title: 'Livro', url: ' ', kind: 'livro' }, { id: ID, now: NOW })
    expect(text).not.toContain('url')
  })

  it('creates the note in reading/, named after the title, numbered when taken', async () => {
    const fs = createMemoryVaultFS()
    const input = { title: 'Um artigo', url: 'https://exemplo.com', kind: 'artigo' as const }
    const first = await createReading(fs, input, { now: NOW })
    const second = await createReading(fs, input, { now: NOW })
    expect(first.path).toBe('reading/Um artigo.md')
    expect(second.path).toBe('reading/Um artigo 2.md')
    const { frontmatterRaw, body } = splitFrontmatter((await fs.readText(first.path)).text)
    expect(frontmatterRaw).toContain('type: reading')
    expect(frontmatterRaw).toMatch(/\nid: [0-9A-Z]{26}\n/u)
    expect(body).toBe('')
  })

  it('names the file "Leitura" when the title has no character a name can hold', async () => {
    const fs = createMemoryVaultFS()
    const made = await createReading(fs, { title: '???', url: '', kind: 'livro' }, { now: NOW })
    expect(made.path).toBe('reading/Leitura.md')
  })

  it('refuses a wrong input, writing nothing', async () => {
    const fs = createMemoryVaultFS()
    await expectUntouched(fs, async () => {
      await expect(
        createReading(fs, { title: 'A', url: 'data:text/html,x', kind: 'artigo' }, { now: NOW }),
      ).rejects.toEqual(new ReadingInputError(['url']))
    })
  })

  it('refuses a link with an invisible format character, writing nothing', async () => {
    expect(
      readingInputProblems({
        title: 'A',
        url: 'https://exemplo.com/\u202Egpj.exe',
        kind: 'artigo',
      }),
    ).toEqual(['url'])
    const fs = createMemoryVaultFS()
    await expectUntouched(fs, async () => {
      await expect(
        createReading(
          fs,
          { title: 'A', url: 'https://exem\u200Bplo.com/', kind: 'artigo' },
          { now: NOW },
        ),
      ).rejects.toEqual(new ReadingInputError(['url']))
    })
  })
})

describe('reading: changing the state', () => {
  const NOTE = `---\ntype: reading\nid: ${ID}\ntitle: "A"\nstatus: quero # depois\nadded: 2026-12-01\n---\nMinha anotação.\n`

  it('changes only the status line, keeping its comment', () => {
    const edited = withReadingStatus(NOTE, 'lendo')
    expect(edited).toEqual({
      ok: true,
      changed: true,
      text: NOTE.replace('status: quero # depois', 'status: lendo # depois'),
    })
    expect(withReadingStatus(NOTE, 'quero')).toEqual({ ok: true, changed: false, text: NOTE })
  })

  it('adds the line when there is none', () => {
    const edited = withReadingStatus('---\ntype: reading\n---\nTexto\n', 'lido')
    expect(edited).toEqual({
      ok: true,
      changed: true,
      text: '---\ntype: reading\nstatus: lido\n---\nTexto\n',
    })
  })

  async function vaultWith(text: string): Promise<VaultFS> {
    const fs = createMemoryVaultFS()
    await fs.write('reading/A.md', text)
    return fs
  }

  it('writes over the version it read', async () => {
    const fs = await vaultWith(NOTE)
    const result = await writeReadingStatus(fs, 'reading/A.md', 'lido')
    expect(result.status).toBe('saved')
    expect((await fs.readText('reading/A.md')).text).toBe(NOTE.replace('quero', 'lido'))
  })

  it('writes nothing when the state is already so', async () => {
    const fs = await vaultWith(NOTE)
    const result = await expectUntouched(fs, () => writeReadingStatus(fs, 'reading/A.md', 'quero'))
    expect(result.status).toBe('saved')
  })

  it('reads again and sets the line on a version changed meanwhile, keeping that change', async () => {
    const base = await vaultWith(NOTE)
    let raced = false
    const fs = withHooks(base, {
      beforeWrite: async (path) => {
        if (raced) return
        raced = true
        await base.write(path, NOTE.replace('Minha anotação.', 'Anotação de outro aparelho.'))
      },
    })
    expect((await writeReadingStatus(fs, 'reading/A.md', 'lendo')).status).toBe('saved')
    expect((await base.readText('reading/A.md')).text).toBe(
      NOTE.replace('quero', 'lendo').replace('Minha anotação.', 'Anotação de outro aparelho.'),
    )
  })

  it('gives up, writing nothing, when the note keeps changing', async () => {
    const base = await vaultWith(NOTE)
    let count = 0
    const fs = withHooks(base, {
      beforeWrite: async (path) => {
        count++
        await base.write(path, NOTE.replace('Minha anotação.', `Versão ${String(count)}.`))
      },
    })
    expect(await writeReadingStatus(fs, 'reading/A.md', 'lido')).toEqual({ status: 'changed' })
    expect((await base.readText('reading/A.md')).text).toContain('status: quero')
  })

  it('reports a missing note and a frontmatter it cannot edit, writing nothing', async () => {
    const fs = await vaultWith('---\n{type: reading, status: quero}\n---\n')
    expect(await writeReadingStatus(fs, 'reading/B.md', 'lido')).toEqual({ status: 'missing' })
    expect(await expectUntouched(fs, () => writeReadingStatus(fs, 'reading/A.md', 'lido'))).toEqual(
      { status: 'refused', reason: 'flow-style' },
    )
  })
})
