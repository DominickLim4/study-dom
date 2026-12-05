import { describe, expect, it } from 'vitest'
import { readOutline } from './course-format'
import {
  coursePresentation,
  editOutline,
  outlineShape,
  restoreLessonLines,
  withCourseInfo,
  type OutlineEdit,
} from './course-outline-edit'
import { splitFrontmatter } from './notes'

const FM = '---\ntype: course\nid: C1\ntitle: "Heaps" # nome\nlevel: iniciante\n---\n'

/** A course body with everything an outline may hold around its items. */
const BODY = [
  'Apresentação do curso, com [[link solto]].', // 0
  '', // 1
  '<!-- nota: não mexer -->', // 2
  '- [[00-antes|Antes de tudo]]', // 3
  '', // 4
  '## Fundamentos', // 5
  '', // 6
  'Texto do módulo.', // 7
  '', // 8
  '- [[01-intro|Introdução]]', // 9
  '- [[02-heap]]', // 10
  '  explicação da aula 2', // 11
  '- [[03-pendente|Ainda não escrita]]', // 12
  '', // 13
  '## Prática', // 14
  '', // 15
  '```md', // 16
  '## Não é módulo', // 17
  '- [[nao-e-aula]]', // 18
  '```', // 19
  '', // 20
  '1. [[04-pratica|Prática]]', // 21
  '2. [[01-intro|Repetida]]', // 22
  '', // 23
].join('\n')

/** BODY with lines replaced: `at` → the lines to put there (an empty list removes it). */
function bodyWith(changes: Record<number, string[]>): string {
  return BODY.split('\n')
    .flatMap((line, index) => changes[index] ?? [line])
    .join('\n')
}

/** BODY without its repeated link. */
const SINGLE = bodyWith({ 22: [] })

function shape(text: string) {
  const outline = readOutline(splitFrontmatter(text).body)
  return {
    modules: outline.modules,
    lessons: outline.lessons.map(({ target, title, module }) =>
      title === undefined ? { target, module } : { target, title, module },
    ),
  }
}

function edited(text: string, edit: OutlineEdit): string {
  const result = editOutline(text, edit)
  if (!result.ok) throw new Error(`refused: ${result.reason}`)
  return result.text
}

const crlf = (text: string) => text.replace(/\n/gu, '\r\n')
const BOM = '﻿'

/** Each edit on FM + BODY, and the body it must give: only the outline lines it names change. */
const cases: { name: string; edit: OutlineEdit; body: string; base?: string }[] = [
  {
    name: 'inserts a lesson before the one at its position, with that item’s marker',
    edit: { op: 'insert-lesson', target: '05-nova', title: 'Nova', module: 0, position: 1 },
    body: bodyWith({ 10: ['- [[05-nova|Nova]]', '- [[02-heap]]'] }),
  },
  {
    name: 'inserts a lesson at the end of a module, after the last item and its text',
    edit: { op: 'insert-lesson', target: '05-nova', title: 'Nova', module: 0, position: 3 },
    body: bodyWith({ 12: ['- [[03-pendente|Ainda não escrita]]', '- [[05-nova|Nova]]'] }),
  },
  {
    name: 'inserts at the end of a numbered list with its marker',
    edit: { op: 'insert-lesson', target: '05-nova', title: 'Nova', module: 1, position: 1 },
    body: bodyWith({ 21: ['1. [[04-pratica|Prática]]', '1. [[05-nova|Nova]]'] }),
  },
  {
    name: 'inserts a loose lesson before the first module',
    edit: { op: 'insert-lesson', target: '05-nova', title: 'Nova', module: -1, position: 0 },
    body: bodyWith({ 3: ['- [[05-nova|Nova]]', '- [[00-antes|Antes de tudo]]'] }),
  },
  {
    name: 'writes a title that would break the link as plain text',
    edit: {
      op: 'insert-lesson',
      target: '05-nova',
      title: '  Arrays [A|B]\n  e mais ',
      module: 0,
      position: 0,
    },
    body: bodyWith({ 9: ['- [[05-nova|Arrays A B e mais]]', '- [[01-intro|Introdução]]'] }),
  },
  {
    name: 'moves a lesson, with the text under it, to another module',
    edit: { op: 'move-lesson', target: '02-heap', module: 1, position: 0 },
    body: bodyWith({
      10: [],
      11: [],
      21: ['1. [[02-heap]]', '  explicação da aula 2', '1. [[04-pratica|Prática]]'],
    }),
  },
  {
    name: 'reorders a lesson inside its module',
    edit: { op: 'move-lesson', target: '03-pendente', module: 0, position: 0 },
    body: bodyWith({
      9: ['- [[03-pendente|Ainda não escrita]]', '- [[01-intro|Introdução]]'],
      12: [],
    }),
  },
  {
    name: 'moves a lesson to the end of its own module',
    edit: { op: 'move-lesson', target: '02-heap', module: 0, position: 2 },
    body: bodyWith({
      10: [],
      11: [],
      12: ['- [[03-pendente|Ainda não escrita]]', '- [[02-heap]]', '  explicação da aula 2'],
    }),
  },
  {
    name: 'moves a loose lesson into a module',
    edit: { op: 'move-lesson', target: '00-antes', module: 0, position: 3 },
    body: bodyWith({
      3: [],
      12: ['- [[03-pendente|Ainda não escrita]]', '- [[00-antes|Antes de tudo]]'],
    }),
  },
  {
    name: 'removes a lesson with the text under it',
    edit: { op: 'remove-lesson', target: '02-heap' },
    body: bodyWith({ 10: [], 11: [] }),
  },
  {
    name: 'removes a pending lesson',
    edit: { op: 'remove-lesson', target: '03-pendente' },
    body: bodyWith({ 12: [] }),
  },
  {
    name: 'retitles a lesson in its link only',
    edit: { op: 'retitle-lesson', target: '02-heap', title: 'Heap binário' },
    body: bodyWith({ 10: ['- [[02-heap|Heap binário]]'] }),
  },
  {
    name: 'retitles a lesson whose link already has a title',
    edit: { op: 'retitle-lesson', target: '01-intro', title: 'Começo' },
    body: bodyWith({ 9: ['- [[01-intro|Começo]]'] }),
  },
  {
    name: 'adds a module before another one',
    edit: { op: 'add-module', name: 'Extra', position: 1 },
    body: bodyWith({ 14: ['## Extra', '', '## Prática'] }),
  },
  {
    name: 'adds a module at the end',
    edit: { op: 'add-module', name: 'Extra', position: 2 },
    body: bodyWith({ 23: ['', '## Extra', ''] }),
  },
  {
    name: 'adds a module before the first one, after the loose lessons',
    edit: { op: 'add-module', name: 'Início', position: 0 },
    body: bodyWith({ 5: ['## Início', '', '## Fundamentos'] }),
  },
  {
    name: 'renames a module',
    edit: { op: 'rename-module', index: 1, name: 'Exercícios' },
    body: bodyWith({ 14: ['## Exercícios'] }),
  },
  {
    name: 'moves a module, with everything under its heading, before another',
    edit: { op: 'move-module', from: 1, to: 0 },
    base: SINGLE,
    body: [
      ...SINGLE.split('\n').slice(0, 5),
      ...SINGLE.split('\n').slice(14, 22),
      '',
      ...SINGLE.split('\n').slice(5, 14),
      '',
    ].join('\n'),
  },
  {
    name: 'moves a module to the end',
    edit: { op: 'move-module', from: 0, to: 1 },
    base: SINGLE,
    body: [
      ...SINGLE.split('\n').slice(0, 5),
      ...SINGLE.split('\n').slice(14, 22),
      '',
      ...SINGLE.split('\n').slice(5, 13),
      '',
    ].join('\n'),
  },
  {
    name: 'removes a module heading: its lessons join the module before (here, the loose ones)',
    edit: { op: 'remove-module', index: 0 },
    body: bodyWith({ 5: [], 6: [] }),
  },
  {
    name: 'removes the last module heading: its lessons join the module before',
    edit: { op: 'remove-module', index: 1 },
    body: bodyWith({ 14: [], 15: [] }),
  },
]

describe('editOutline', () => {
  describe.each(cases)('$name', ({ edit, body, base = BODY }) => {
    it('changes only the outline lines it names', () => {
      expect(edited(FM + base, edit)).toBe(FM + body)
    })

    it('keeps CRLF line breaks', () => {
      expect(edited(crlf(FM + base), edit)).toBe(crlf(FM + body))
    })

    it('keeps a byte order mark, with frontmatter or without', () => {
      expect(edited(BOM + FM + base, edit)).toBe(BOM + FM + body)
      expect(edited(BOM + base, edit)).toBe(BOM + body)
    })
  })

  it('refuses a module move that would change which of two links to a lesson counts', () => {
    expect(editOutline(FM + BODY, { op: 'move-module', from: 1, to: 0 })).toEqual({
      ok: false,
      reason: 'unsafe',
    })
  })

  it('gives the outline the edit means', () => {
    const before = shape(FM + BODY)
    const moved = shape(
      edited(FM + BODY, { op: 'move-lesson', target: '02-heap', module: 1, position: 0 }),
    )
    expect(moved.lessons.map((lesson) => [lesson.target, lesson.module])).toEqual([
      ['00-antes', -1],
      ['01-intro', 0],
      ['03-pendente', 0],
      ['02-heap', 1],
      ['04-pratica', 1],
    ])
    const removed = shape(edited(FM + BODY, { op: 'remove-module', index: 0 }))
    expect(removed.modules).toEqual(['Prática'])
    expect(removed.lessons.map((lesson) => lesson.module)).toEqual([-1, -1, -1, -1, 0])
    expect(before.lessons).toHaveLength(5)
  })

  it('reports what a removal took out, so it can be put back exactly', () => {
    const text = FM + BODY
    const result = editOutline(text, { op: 'remove-lesson', target: '02-heap' })
    if (!result.ok) throw new Error(result.reason)
    expect(result.removed).toBeDefined()
    const { offset, text: lines } = result.removed ?? { offset: 0, text: '' }
    expect(lines).toBe('- [[02-heap]]\n  explicação da aula 2\n')
    expect(result.text.slice(0, offset) + lines + result.text.slice(offset)).toBe(text)
  })

  it('removes a blank line left between two blank lines, and gives it back', () => {
    const text = '## A\n\n- [[a]]\n\n## B\n\n- [[b]]\n'
    const result = editOutline(text, { op: 'remove-lesson', target: 'a' })
    if (!result.ok) throw new Error(result.reason)
    expect(result.text).toBe('## A\n\n## B\n\n- [[b]]\n')
    const removed = result.removed ?? { offset: 0, text: '' }
    expect(
      result.text.slice(0, removed.offset) + removed.text + result.text.slice(removed.offset),
    ).toBe(text)
  })

  it('refuses a lesson or module that is not in the outline, and bad positions', () => {
    const text = FM + BODY
    const refusals: [OutlineEdit, string][] = [
      [{ op: 'move-lesson', target: 'nao-e-aula', module: 0, position: 0 }, 'not-found'],
      [{ op: 'remove-lesson', target: 'link solto' }, 'not-found'],
      [{ op: 'retitle-lesson', target: 'zzz', title: 'x' }, 'not-found'],
      [{ op: 'move-lesson', target: '02-heap', module: 2, position: 0 }, 'not-found'],
      [{ op: 'move-lesson', target: '02-heap', module: 0, position: 3 }, 'invalid'],
      [{ op: 'insert-lesson', target: 'n', title: 'N', module: 0, position: 4 }, 'invalid'],
      [{ op: 'insert-lesson', target: 'n', title: 'N', module: 0, position: -1 }, 'invalid'],
      [{ op: 'insert-lesson', target: 'n', title: ' [|] ', module: 0, position: 0 }, 'invalid'],
      [{ op: 'insert-lesson', target: '01-intro', title: 'X', module: 0, position: 0 }, 'invalid'],
      [{ op: 'insert-lesson', target: 'a|b', title: 'X', module: 0, position: 0 }, 'invalid'],
      [{ op: 'rename-module', index: 2, name: 'X' }, 'not-found'],
      [{ op: 'rename-module', index: 0, name: '   ' }, 'invalid'],
      [{ op: 'add-module', name: 'X', position: 3 }, 'invalid'],
      [{ op: 'move-module', from: 0, to: 2 }, 'invalid'],
      [{ op: 'remove-module', index: -1 }, 'not-found'],
      [{ op: 'retitle-lesson', target: '02-heap', title: 'x'.repeat(201) }, 'invalid'],
    ]
    for (const [edit, reason] of refusals) {
      expect(editOutline(text, edit), JSON.stringify(edit)).toEqual({ ok: false, reason })
    }
  })

  it('refuses a module named by a heading that no longer stands at its index', () => {
    const text = FM + BODY
    // The screen saw "Prática" at 0 (before "Fundamentos" was added back above it, say).
    const stale: OutlineEdit[] = [
      { op: 'rename-module', index: 0, module: 'Prática', name: 'X' },
      { op: 'move-module', from: 0, module: 'Prática', to: 1 },
      { op: 'remove-module', index: 0, module: 'Prática' },
    ]
    for (const edit of stale) {
      expect(editOutline(text, edit), JSON.stringify(edit)).toEqual({
        ok: false,
        reason: 'not-found',
      })
    }
    const current: OutlineEdit[] = [
      { op: 'rename-module', index: 1, module: 'Prática', name: 'X' },
      { op: 'remove-module', index: 1, module: 'Prática' },
    ]
    for (const edit of current) expect(editOutline(text, edit).ok, JSON.stringify(edit)).toBe(true)
    // (Moving Prática up is refused here for another reason: see the test about two links.)
    const twoModules = '## A\n\n- [[a]]\n\n## B\n\n- [[b]]\n'
    expect(editOutline(twoModules, { op: 'move-module', from: 1, module: 'B', to: 0 }).ok).toBe(
      true,
    )
    expect(editOutline(twoModules, { op: 'move-module', from: 1, module: 'A', to: 0 })).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })

  it('refuses to move or remove a lesson its outline links twice', () => {
    for (const edit of [
      { op: 'remove-lesson', target: '01-intro' },
      { op: 'move-lesson', target: '01-intro', module: 1, position: 1 },
    ] satisfies OutlineEdit[]) {
      expect(editOutline(FM + BODY, edit)).toEqual({ ok: false, reason: 'repeated' })
    }
    // Its title is the first link's; retitling it is safe.
    expect(edited(FM + BODY, { op: 'retitle-lesson', target: '01-intro', title: 'Oi' })).toBe(
      FM + bodyWith({ 9: ['- [[01-intro|Oi]]'] }),
    )
  })

  it('writes a module name that would read back differently as refused', () => {
    expect(editOutline(FM + BODY, { op: 'add-module', name: 'Fim ##', position: 2 })).toEqual({
      ok: false,
      reason: 'unsafe',
    })
    expect(edited(FM + BODY, { op: 'rename-module', index: 0, name: 'C# e F#' })).toBe(
      FM + bodyWith({ 5: ['## C# e F#'] }),
    )
  })

  it('refuses an insertion that would land inside an unclosed code block', () => {
    const text = '- [[a]]\n\n```\ncódigo sem fim\n'
    expect(
      editOutline(text, { op: 'insert-lesson', target: 'b', title: 'B', module: -1, position: 1 }),
    ).toEqual({ ok: true, text: '- [[a]]\n- [[b|B]]\n\n```\ncódigo sem fim\n', changed: true })
    expect(editOutline(text, { op: 'add-module', name: 'M', position: 0 })).toEqual({
      ok: false,
      reason: 'unsafe',
    })
  })

  it('starts an outline in a course that has none', () => {
    const empty = `${FM}Só a apresentação.\n`
    expect(
      edited(empty, { op: 'insert-lesson', target: 'a', title: 'A', module: -1, position: 0 }),
    ).toBe(`${FM}Só a apresentação.\n\n- [[a|A]]\n`)
    const noNewline = `${FM}Só a apresentação.`
    expect(
      edited(noNewline, { op: 'insert-lesson', target: 'a', title: 'A', module: -1, position: 0 }),
    ).toBe(`${FM}Só a apresentação.\n\n- [[a|A]]`)
    expect(edited(FM, { op: 'add-module', name: 'Um', position: 0 })).toBe(`${FM}## Um\n`)
    expect(
      edited(`${FM}## Um\n`, {
        op: 'insert-lesson',
        target: 'a',
        title: 'A',
        module: 0,
        position: 0,
      }),
    ).toBe(`${FM}## Um\n\n- [[a|A]]\n`)
    expect(
      edited(`${FM}## Um\n## Dois\n`, {
        op: 'insert-lesson',
        target: 'a',
        title: 'A',
        module: 0,
        position: 0,
      }),
    ).toBe(`${FM}## Um\n\n- [[a|A]]\n\n## Dois\n`)
    expect(
      edited(`${FM}Texto.\n## Um\n`, {
        op: 'insert-lesson',
        target: 'a',
        title: 'A',
        module: -1,
        position: 0,
      }),
    ).toBe(`${FM}Texto.\n\n- [[a|A]]\n\n## Um\n`)
  })

  it('keeps a file without a final line break as it was, outside the edit', () => {
    const text = `${FM}## Um\n- [[a]]\n- [[b]]`
    expect(edited(text, { op: 'remove-lesson', target: 'a' })).toBe(`${FM}## Um\n- [[b]]`)
    expect(edited(text, { op: 'move-lesson', target: 'a', module: 0, position: 1 })).toBe(
      `${FM}## Um\n- [[b]]\n- [[a]]`,
    )
    expect(edited(text, { op: 'retitle-lesson', target: 'b', title: 'B' })).toBe(
      `${FM}## Um\n- [[a]]\n- [[b|B]]`,
    )
  })

  it('works with 100 modules, and refuses a 101st', () => {
    const body = Array.from(
      { length: 100 },
      (_, index) => `## M${String(index)}\n\n- [[l${String(index)}]]\n`,
    ).join('\n')
    const text = FM + body
    expect(editOutline(text, { op: 'add-module', name: 'Mais', position: 50 })).toEqual({
      ok: false,
      reason: 'limit',
    })
    const moved = edited(text, { op: 'move-module', from: 99, to: 0 })
    const outline = shape(moved)
    expect(outline.modules[0]).toBe('M99')
    expect(outline.modules[1]).toBe('M0')
    expect(outline.lessons[0]).toEqual({ target: 'l99', module: 0 })
    const lesson = edited(text, { op: 'move-lesson', target: 'l0', module: 99, position: 1 })
    expect(shape(lesson).lessons.at(-1)).toEqual({ target: 'l0', module: 99 })
    // The blank line that kept l0 apart from its heading's next one goes with it.
    expect(lesson.length).toBe(text.length - 1)
  })

  it('refuses a lesson past the limit', () => {
    const body = Array.from({ length: 500 }, (_, index) => `- [[l${String(index)}]]`).join('\n')
    expect(
      editOutline(`${FM}${body}\n`, {
        op: 'insert-lesson',
        target: 'n',
        title: 'N',
        module: -1,
        position: 0,
      }),
    ).toEqual({ ok: false, reason: 'limit' })
  })

  it('leaves the file as it is when nothing changes', () => {
    const text = FM + BODY
    expect(
      editOutline(text, { op: 'move-lesson', target: '02-heap', module: 0, position: 1 }),
    ).toEqual({ ok: true, text, changed: false })
    expect(editOutline(text, { op: 'rename-module', index: 0, name: 'Fundamentos' })).toEqual({
      ok: true,
      text,
      changed: false,
    })
  })
})

describe('coursePresentation', () => {
  it('reads the paragraph before the outline', () => {
    expect(coursePresentation(BODY)).toEqual({
      text: 'Apresentação do curso, com [[link solto]].',
      editable: false,
    })
    expect(coursePresentation('\nUma frase\nem duas linhas.\n\n## Um\n')).toEqual({
      text: 'Uma frase em duas linhas.',
      editable: true,
    })
    expect(coursePresentation('## Um\n- [[a]]\n')).toEqual({ text: '', editable: true })
    expect(coursePresentation('# Título\n\nTexto.\n\n## Um\n')).toEqual({
      text: 'Título Texto.',
      editable: false,
    })
  })
})

describe('withCourseInfo', () => {
  const text = `${FM}Apresentação antiga.\n\n## Um\n\n- [[a|A]]\n`

  it('changes only the lines of what changed', () => {
    expect(withCourseInfo(text, { title: 'Heaps e filas' })).toEqual({
      ok: true,
      changed: true,
      text: text.replace('title: "Heaps" # nome', 'title: "Heaps e filas" # nome'),
    })
    expect(withCourseInfo(text, { level: null, category: ['Backend', 'Python'] })).toEqual({
      ok: true,
      changed: true,
      text: text
        .replace('level: iniciante\n', '')
        .replace('---\nApresentação', 'category: "Backend/Python"\n---\nApresentação'),
    })
    expect(withCourseInfo(text, { description: 'Nova [[x]]\napresentação.' })).toEqual({
      ok: true,
      changed: true,
      text: text.replace('Apresentação antiga.', 'Nova \\[\\[x]] apresentação.'),
    })
    expect(withCourseInfo(crlf(text), { description: null })).toEqual({
      ok: true,
      changed: true,
      text: crlf(`${FM}## Um\n\n- [[a|A]]\n`),
    })
    expect(withCourseInfo(`${FM}## Um\n`, { description: 'Nova.' })).toEqual({
      ok: true,
      changed: true,
      text: `${FM}Nova.\n\n## Um\n`,
    })
  })

  it('refuses what it cannot write safely', () => {
    expect(withCourseInfo(text, { title: '  ' })).toEqual({ ok: false, reason: 'invalid' })
    expect(withCourseInfo(text, { level: 'x'.repeat(51) })).toEqual({
      ok: false,
      reason: 'invalid',
    })
    expect(withCourseInfo(text, { category: ['a/b'] })).toEqual({ ok: false, reason: 'invalid' })
    expect(withCourseInfo(FM + BODY, { description: 'x' })).toEqual({
      ok: false,
      reason: 'presentation',
    })
    expect(withCourseInfo('---\n{title: x}\n---\n', { title: 'y' })).toEqual({
      ok: false,
      reason: 'frontmatter',
    })
    expect(withCourseInfo(text, {})).toEqual({ ok: true, changed: false, text })
  })
})

describe('restoreLessonLines', () => {
  const NO_BREAK = '---\nid: c1\n---\n## M\n- [[a|A]]\n- [[b|B]]'

  function removeB(text: string) {
    const removed = editOutline(text, { op: 'remove-lesson', target: 'b' })
    if (!removed.ok || removed.removed === undefined) throw new Error('not removed')
    return {
      text: removed.text,
      item: { ...removed.removed, target: 'b', module: 0, position: 1 },
    }
  }

  it('puts the last lesson of a file without a final break back on its own line', () => {
    const { text, item } = removeB(NO_BREAK)
    expect(text).toBe('---\nid: c1\n---\n## M\n- [[a|A]]')
    const restored = restoreLessonLines(text, item, true)
    expect(restored).toEqual({ ok: true, text: NO_BREAK, changed: true })
  })

  it('puts the last lesson back on its own line in a file with CRLF breaks', () => {
    const crlf = NO_BREAK.replaceAll('\n', '\r\n')
    const { text, item } = removeB(crlf)
    expect(restoreLessonLines(text, item, true)).toEqual({ ok: true, text: crlf, changed: true })
  })

  it('places the lesson by its position when the exact place no longer reads as it was', () => {
    const { item } = removeB(NO_BREAK)
    // Said to be the same text, but it is not: the offset now falls inside another line.
    const changed = '---\nid: c1\n---\n## M\n- [[a|Aula A]]\n- [[c|C]]\n'
    const restored = restoreLessonLines(changed, item, true)
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(outlineShape(restored.text).lessons.map((lesson) => lesson.target)).toEqual([
      'a',
      'b',
      'c',
    ])
  })
})
