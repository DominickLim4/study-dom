import { describe, expect, it } from 'vitest'
import { HEALTH_KINDS, noteRole, vaultHealth, type HealthInput, type HealthNote } from './health'

function note(path: string, fields: Partial<HealthNote> = {}): HealthNote {
  return {
    path,
    role: 'note',
    readable: true,
    size: 40,
    links: [],
    incoming: 0,
    cards: [],
    brokenCards: [],
    ...fields,
  }
}

function link(target: string, line: number, resolved: string | null) {
  return { target, embed: false, line, resolved, context: `ver ${target}` }
}

const EMPTY: HealthInput = { notes: [], files: [], problems: [], tracks: [], readings: [] }

function health(input: Partial<HealthInput>) {
  return vaultHealth({ ...EMPTY, ...input })
}

function kinds(input: Partial<HealthInput>) {
  return health(input).groups.map((group) => [group.kind, group.count])
}

describe('vault health: the report', () => {
  it('is empty for a vault with nothing to fix', () => {
    const linked = [
      note('notes/A.md', { links: [link('B', 0, 'notes/B.md')] }),
      note('notes/B.md', { incoming: 1 }),
    ]
    expect(health({ notes: linked })).toEqual({ groups: [], total: 0 })
  })

  it('groups findings by kind, in a fixed order, each with its count', () => {
    const report = health({
      notes: [
        note('notes/A.md', {
          incoming: 1,
          links: [link('Nada', 2, null), link('Outra', 5, null)],
          brokenCards: [{ line: 7, message: 'front: missing' }],
        }),
      ],
      files: [{ path: 'notes/Vazia.md', kind: 'file', size: 0 }],
    })
    expect(report.total).toBe(4)
    expect(report.groups.map((group) => [group.kind, group.count])).toEqual([
      ['broken-link', 2],
      ['broken-card', 1],
      ['empty-file', 1],
    ])
    const order = report.groups.map((group) => HEALTH_KINDS.indexOf(group.kind))
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })
})

describe('vault health: broken links', () => {
  it('lists each link that resolves to nothing, with its note, line and target', () => {
    const report = health({
      notes: [
        note('notes/B.md', { links: [link('Zeta', 4, null)], incoming: 1 }),
        note('notes/A.md', {
          links: [
            link('B', 0, 'notes/B.md'),
            { ...link('Grafos', 3, null), heading: 'Busca' },
            { ...link('mapa.png', 1, null), embed: true },
          ],
        }),
      ],
    })
    expect(report.groups[0]?.findings).toEqual([
      {
        kind: 'broken-link',
        path: 'notes/A.md',
        title: 'A',
        target: 'mapa.png',
        embed: true,
        line: 1,
        occurrence: 0,
        context: 'ver mapa.png',
      },
      {
        kind: 'broken-link',
        path: 'notes/A.md',
        title: 'A',
        target: 'Grafos',
        heading: 'Busca',
        embed: false,
        line: 3,
        occurrence: 0,
        context: 'ver Grafos',
      },
      {
        kind: 'broken-link',
        path: 'notes/B.md',
        title: 'B',
        target: 'Zeta',
        embed: false,
        line: 4,
        occurrence: 0,
        context: 'ver Zeta',
      },
    ])
  })

  it('counts which mention of the same target a link is, to find it in the note', () => {
    const report = health({
      notes: [
        note('notes/A.md', {
          links: [link('X', 0, null), link('Y', 1, 'notes/Y.md'), link('x', 2, null)],
        }),
      ],
    })
    expect(
      report.groups[0]?.findings.map((finding) => 'occurrence' in finding && finding.occurrence),
    ).toEqual([0, 1])
  })

  it("leaves out a course's outline and a roadmap: their own screens report them", () => {
    const report = health({
      notes: [
        note('courses/py/course.md', { role: 'course', links: [link('01-intro', 3, null)] }),
        note('tracks/Python.md', { role: 'track', links: [link('two-sum', 3, null)] }),
        note('courses/py/01.md', { role: 'lesson', links: [link('Nada', 0, null)] }),
      ],
    })
    expect(report.groups.map((group) => group.kind)).toEqual(['broken-link'])
    expect(report.groups[0]?.findings).toMatchObject([{ path: 'courses/py/01.md' }])
  })
})

describe('vault health: orphan notes', () => {
  it('lists a note with no link out and none in', () => {
    expect(kinds({ notes: [note('notes/Solta.md')] })).toEqual([['orphan', 1]])
    expect(health({ notes: [note('notes/Solta.md')] }).groups[0]?.findings).toEqual([
      { kind: 'orphan', path: 'notes/Solta.md', title: 'Solta' },
    ])
  })

  it('does not list a note linked from another one, or linking to a file', () => {
    expect(kinds({ notes: [note('notes/A.md', { incoming: 1 })] })).toEqual([])
    expect(
      kinds({
        notes: [note('notes/A.md', { links: [link('img.png', 0, 'attachments/img.png')] })],
      }),
    ).toEqual([])
  })

  it('counts a link to itself, or one that resolves to nothing, as no link', () => {
    const self = note('notes/A.md', { links: [link('#Topo', 0, 'notes/A.md')] })
    expect(kinds({ notes: [self] })).toEqual([['orphan', 1]])
    const broken = note('notes/B.md', { links: [link('Nada', 0, null)] })
    expect(kinds({ notes: [broken] })).toEqual([
      ['broken-link', 1],
      ['orphan', 1],
    ])
  })

  it('leaves out notes that live on their own screen or by their date', () => {
    const roles = [
      'daily',
      'blog',
      'track',
      'lesson',
      'course',
      'problem',
      'deck',
      'reading',
      'topic',
    ] as const
    const notes = roles.map((role) => note(`x/${role}.md`, { role }))
    expect(kinds({ notes })).toEqual([])
  })

  it('still checks the links and cards of a topic of the question bank', () => {
    // Questões shows the quizzes that cannot be read; a topic's links and cards are reported here.
    const topic = note('questions/Redes.md', {
      role: 'topic',
      links: [link('Sumida', 2, null)],
      brokenCards: [{ line: 6, message: 'back: missing' }],
    })
    expect(kinds({ notes: [topic] })).toEqual([
      ['broken-link', 1],
      ['broken-card', 1],
    ])
  })

  it('leaves out a note it could not read, and an empty one (listed as empty)', () => {
    const notes = [
      note('notes/Grande.md', { readable: false }),
      note('notes/Vazia.md', { size: 0 }),
    ]
    expect(kinds({ notes, files: [{ path: 'notes/Vazia.md', kind: 'file', size: 0 }] })).toEqual([
      ['empty-file', 1],
    ])
  })
})

describe('vault health: what each note is', () => {
  const plain = { lesson: false, reading: false }
  it('knows the daily notes, the blog and the roadmaps by their place', () => {
    expect(noteRole('daily/2026-12-06.md', plain)).toBe('daily')
    expect(noteRole('Daily/2026-12-06.md', plain)).toBe('daily')
    expect(noteRole('daily/Ideias.md', plain)).toBe('note')
    expect(noteRole('blog/Primeiro post.md', plain)).toBe('blog')
    expect(noteRole('tracks/Python.md', plain)).toBe('track')
  })

  it("knows a course's file, a problem's statement and a pack by their place", () => {
    expect(noteRole('courses/py/course.md', plain)).toBe('course')
    expect(noteRole('problems/two-sum/problem.md', plain)).toBe('problem')
    expect(noteRole('flashcards/Redes/TCP/deck.md', plain)).toBe('deck')
  })

  it('knows a topic of the question bank by its place, at any depth', () => {
    expect(noteRole('questions/Redes.md', plain)).toBe('topic')
    expect(noteRole('Questions/Informática/Redes/TCP.md', plain)).toBe('topic')
    expect(noteRole('questions/Redes.md', { lesson: true, reading: true })).toBe('topic')
    expect(noteRole('notes/questions/Redes.md', plain)).toBe('note')
  })

  it('knows a lesson and a reading by their type, wherever they are', () => {
    expect(noteRole('notes/aula.md', { lesson: true, reading: false })).toBe('lesson')
    expect(noteRole('notes/Livro.md', { lesson: false, reading: true })).toBe('reading')
    expect(noteRole('notes/Livro.md', plain)).toBe('note')
  })
})

describe('vault health: cards', () => {
  it('lists broken card blocks with their line and reason', () => {
    const report = health({
      notes: [
        note('notes/A.md', {
          incoming: 1,
          brokenCards: [{ line: 9, message: 'back: missing' }],
        }),
      ],
    })
    expect(report.groups[0]?.findings).toEqual([
      { kind: 'broken-card', path: 'notes/A.md', title: 'A', line: 9, message: 'back: missing' },
    ])
  })

  it('lists an id written in more than one note once, with every place', () => {
    const report = health({
      notes: [
        note('notes/B.md', { incoming: 1, cards: [{ id: 'c1', line: 3 }] }),
        note('notes/A.md', {
          incoming: 1,
          cards: [
            { id: 'c1', line: 1 },
            { id: 'c2', line: 5 },
          ],
        }),
      ],
    })
    expect(report.groups[0]).toEqual({
      kind: 'duplicate-card',
      count: 1,
      findings: [
        {
          kind: 'duplicate-card',
          id: 'c1',
          sources: [
            { path: 'notes/A.md', title: 'A', line: 1 },
            { path: 'notes/B.md', title: 'B', line: 3 },
          ],
        },
      ],
    })
  })
})

describe('vault health: files, problems, roadmaps and readings', () => {
  it('lists empty files, but not folders', () => {
    const report = health({
      files: [
        { path: 'attachments/x.png', kind: 'file', size: 0 },
        { path: 'notes', kind: 'dir', size: 0 },
        { path: 'notes/A.md', kind: 'file', size: 3 },
      ],
    })
    expect(report.groups[0]?.findings).toEqual([
      { kind: 'empty-file', path: 'attachments/x.png', title: 'x.png' },
    ])
  })

  it('lists problems with issues', () => {
    const report = health({
      problems: [
        { path: 'problems/a/problem.md', dir: 'problems/a', title: 'A', issues: [] },
        {
          path: 'problems/b/problem.md',
          dir: 'problems/b',
          title: 'B',
          issues: [{ field: 'tests', message: 'tests.json is not JSON' }],
        },
      ],
    })
    expect(report.groups[0]?.findings).toEqual([
      {
        kind: 'problem',
        path: 'problems/b/problem.md',
        dir: 'problems/b',
        title: 'B',
        issues: [{ field: 'tests', message: 'tests.json is not JSON' }],
      },
    ])
  })

  it('lists the roadmap items that point to nothing', () => {
    const report = health({
      tracks: [
        {
          path: 'tracks/Python.md',
          title: 'Python',
          items: [
            { target: 'Funções', line: 4, kind: 'note' },
            { target: 'Sumida', line: 7, kind: 'unresolved' },
          ],
        },
      ],
    })
    expect(report.groups[0]?.findings).toEqual([
      { kind: 'track-item', path: 'tracks/Python.md', title: 'Python', target: 'Sumida', line: 7 },
    ])
  })

  it('lists readings with something wrong, such as a link that is not http(s)', () => {
    const issues = [{ field: 'url', message: 'not an http(s) link' }]
    const report = health({
      readings: [
        { path: 'reading/B.md', title: 'B', issues },
        { path: 'reading/A.md', title: 'A', issues: [] },
      ],
    })
    expect(report.groups[0]?.findings).toEqual([
      { kind: 'reading', path: 'reading/B.md', title: 'B', issues },
    ])
  })
})
