import { describe, expect, it } from 'vitest'
import { parseTasks, setTaskChecked, setTaskMeta, formatTask, type ParsedTask } from './tasks'
import { compose, pick, seededRandom } from './testing/random'
import { expectLinear } from './testing/scaling'

const TODAY = '2026-12-01'

function summary(body: string): [number, string, string][] {
  return parseTasks(body).map((task) => [task.line, task.checked ? 'x' : ' ', task.text])
}

// ---- H3: what is a task --------------------------------------------------------------------

describe('parseTasks: what is a task (H3)', () => {
  it.each([
    ['a dash item', '- [ ] estudar heaps', [[0, ' ', 'estudar heaps']]],
    [
      'every bullet and box',
      '* [x] a\n+ [X] b\n- [ ] c',
      [
        [0, 'x', 'a'],
        [1, 'x', 'b'],
        [2, ' ', 'c'],
      ],
    ],
    [
      'ordered items, both delimiters',
      '1. [ ] a\n2) [x] b\n10. [ ] c',
      [
        [0, ' ', 'a'],
        [1, 'x', 'b'],
        [2, ' ', 'c'],
      ],
    ],
    ['a tab after the box', '- [ ]\tcom tab', [[0, ' ', 'com tab']]],
    ['a tab after the marker', '-\t[ ] y', [[0, ' ', 'y']]],
    ['spaces around the box', '-   [ ]   folga', [[0, ' ', 'folga']]],
    [
      'an empty box at the end of the line',
      '- [ ]\n- [x]   ',
      [
        [0, ' ', ''],
        [1, 'x', ''],
      ],
    ],
    [
      'a quote',
      '> - [ ] citada\n> > - [x] dupla',
      [
        [0, ' ', 'citada'],
        [1, 'x', 'dupla'],
      ],
    ],
    ['a callout', '> [!note] Aviso\n> - [ ] na chamada', [[1, ' ', 'na chamada']]],
    ['an item nested under a plain item', '- item\n  - [ ] filha', [[1, ' ', 'filha']]],
    ['an item nested four spaces under a list', '- a\n    - [ ] sub', [[1, ' ', 'sub']]],
    ['two markers on one line', '- - [ ] na mesma linha', [[0, ' ', 'na mesma linha']]],
    ['an item right after a paragraph', 'Parágrafo.\n- [ ] interrompe', [[1, ' ', 'interrompe']]],
    ['an ordered item after indented code', '    código\n2. [ ] depois', [[1, ' ', 'depois']]],
    ['an item that breaks a table', 'a | b\n--- | ---\n- [ ] x | y', [[2, ' ', 'x | y']]],
    ['an item after a code span that never closed', 'a `b\n- [ ] x `', [[1, ' ', 'x `']]],
    ['an item after an inline %% that never closed', 'a %% b\n- [ ] x %%', [[1, ' ', 'x %%']]],
    [
      'items that each hold one %%',
      '- [ ] a %%\n- [ ] b %%',
      [
        [0, ' ', 'a %%'],
        [1, ' ', 'b %%'],
      ],
    ],
    ['an item after a fence that ended with its quote', '> ```\n> a\n\n- [ ] x', [[3, ' ', 'x']]],
    ['an item after a closed comment block', '%%\nx\n%%\n- [ ] depois', [[3, ' ', 'depois']]],
    [
      'an item after an HTML block that ended at a blank line',
      '<div>\nx\n\n- [ ] fora\n</div>',
      [[3, ' ', 'fora']],
    ],
    ['an item after a %% line that nothing closes', '%%\n- [ ] visível', [[1, ' ', 'visível']]],
    [
      'an item after an inline HTML comment that never closed',
      'a <!-- b\n\n- [ ] x',
      [[2, ' ', 'x']],
    ],
    [
      'an item after a comment block closed by a lazy line',
      '- item\n\n   %%\n%%\n    - [ ] e',
      [[4, ' ', 'e']],
    ],
    [
      'an item after a comment block whose lazy closing line could open another',
      '- item\n  %%\n%% x\n  - [ ] e\n%%',
      [[3, ' ', 'e']],
    ],
  ])('finds %s', (_name, body, expected) => {
    expect(summary(body)).toEqual(expected)
  })

  it.each([
    ['a backtick fence', '```\n- [ ] x\n```'],
    ['a tilde fence', '~~~md\n- [ ] x\n~~~'],
    ['a fence never closed', 'texto\n```\n- [ ] x\n\n- [ ] y'],
    ['a fence inside a quote', '> ```\n> - [ ] x\n> ```'],
    ['a fence inside a list item', '- a\n  ```\n  - [ ] x\n  ```'],
    ['inline code', '`- [ ] x`'],
    ['an HTML comment block', '<!--\n- [ ] x\n-->'],
    ['an HTML comment never closed', '<!--\n\n- [ ] x'],
    ['a %% comment block', '%%\n- [ ] x\n%%'],
    ['a %% comment block indented three spaces', '   %%\n- [ ] x\n%%'],
    ['a %% comment block inside a list item', '- a\n  %%\n  - [ ] x\n  %%'],
    ['a %% comment block holding blank lines', '%%\n\n- [ ] x\n\n%%'],
    ['an HTML block', '<div>\n- [ ] x\n</div>'],
    ['a box in the middle of a sentence', 'texto [x] no meio e [ ] outro'],
    ['a box without a list marker', '[ ] sem marcador'],
    ['a link after the box', '- [ ](https://exemplo.com)\n- [x](url)'],
    ['text glued to the box', '- [x]texto'],
    ['two spaces in the box', '- [  ] dois espaços'],
    ['a tab in the box', '- [\t] tab na caixa'],
    ['another letter in the box', '- [y] outra letra\n- [-] traço'],
    ['an escaped bracket', '- \\[ ] escapada'],
    ['a table row', '| - [ ] x | y |\n| --- | --- |\n| - [ ] z | w |'],
    ['an indented code block', '    - [ ] x'],
    ['a paragraph continued by an indented line', 'p\n    - [ ] x'],
    ['an indented code block inside an item', '- a\n\n      - [ ] x'],
    ['an ordered item other than 1 after a paragraph', 'p\n2. [ ] x'],
    ['a heading inside an item', '- # [ ] x'],
    ['an item whose content is indented code', '-     [ ] x'],
    ['a quote inside an item', '- > [ ] x'],
    ['a heading', '# - [ ] x'],
    ['a marker without a space', '-[ ] x'],
  ])('finds no task in %s', (_name, body) => {
    expect(parseTasks(body)).toEqual([])
  })

  it('gives each task its line in the body and the exact line, without the line break', () => {
    const body = 'texto\r\n- [ ] a\r\n\r\n  - [x] b  \r\n- [ ] c'
    expect(parseTasks(body).map(({ line, raw }) => [line, raw])).toEqual([
      [1, '- [ ] a'],
      [3, '  - [x] b  '],
      [4, '- [ ] c'],
    ])
  })

  it('counts lines ended by LF, CRLF or a lone CR alike', () => {
    expect(parseTasks('a\r- [ ] b\n- [ ] c\r\n- [ ] d').map((task) => task.line)).toEqual([1, 2, 3])
  })

  it('leaves a byte order mark out of the first line', () => {
    expect(parseTasks('\uFEFF- [ ] a\n- [ ] b')).toMatchObject([
      { line: 0, raw: '- [ ] a' },
      { line: 1, raw: '- [ ] b' },
    ])
  })

  it('reads depth as the number of tasks the item is nested in', () => {
    const body = [
      '- [ ] A',
      '  - [ ] B',
      '    - [x] C',
      '  - nota sem caixa',
      '    - [ ] D',
      '- [ ] E',
      '> - [ ] F',
      '>   - [ ] G',
    ].join('\n')
    expect(parseTasks(body).map((task) => [task.text, task.depth])).toEqual([
      ['A', 0],
      ['B', 1],
      ['C', 2],
      ['D', 1],
      ['E', 0],
      ['F', 0],
      ['G', 1],
    ])
  })

  it('keeps an item open over a lazy line, so what follows still nests in it', () => {
    expect(parseTasks('- [ ] a\nlinha preguiçosa\n  - [ ] b').map((task) => task.depth)).toEqual([
      0, 1,
    ])
    expect(parseTasks('- [ ] a\n\nnão preguiçosa\n  - [ ] b').map((task) => task.depth)).toEqual([
      0, 0,
    ])
  })

  it('reads only the first line of an item: a continuation line is not part of the task', () => {
    expect(parseTasks('- [ ] a\n  @due(2026-12-05) continuação\nlazy')).toEqual<ParsedTask[]>([
      { line: 0, raw: '- [ ] a', checked: false, text: 'a', depth: 0 },
    ])
  })
})

// ---- H4: metadata ---------------------------------------------------------------------------

describe('parseTasks: metadata (H4)', () => {
  const one = (line: string) => {
    const [task] = parseTasks(line)
    if (task === undefined) throw new Error(`no task in ${line}`)
    const rest: Partial<ParsedTask> = { ...task }
    delete rest.line
    delete rest.raw
    delete rest.depth
    return rest
  }

  it('reads due, priority and done, and leaves them out of the text', () => {
    expect(one('- [ ] estudar heaps @due(2026-12-05) @priority(high)')).toEqual({
      checked: false,
      text: 'estudar heaps',
      due: '2026-12-05',
      priority: 'high',
    })
    expect(one('- [x] ler capítulo @done(2026-11-30)')).toEqual({
      checked: true,
      text: 'ler capítulo',
      done: '2026-11-30',
    })
    for (const priority of ['high', 'medium', 'low'] as const) {
      expect(one(`- [ ] a @priority(${priority})`)).toMatchObject({ priority, text: 'a' })
    }
  })

  it('removes a field with the space before it, wherever it is', () => {
    expect(one('- [ ] @due(2026-12-05) estudar').text).toBe('estudar')
    expect(one('- [ ] a @due(2026-12-05) b').text).toBe('a b')
    expect(one('- [ ] a\t@priority(low)\tb').text).toBe('a\tb')
    expect(one('- [ ] a @due(2026-12-05)   ').text).toBe('a')
    expect(one('- [ ] @due(2026-12-05)')).toEqual({ checked: false, text: '', due: '2026-12-05' })
  })

  it('keeps wikilinks, tags, unknown keys and Dataview fields as text', () => {
    expect(
      one('- [ ] ler [[Grafos|grafos]] #estudo @tag(x) [due:: 2026-12-05] @due(2026-12-06)'),
    ).toEqual({
      checked: false,
      text: 'ler [[Grafos|grafos]] #estudo @tag(x) [due:: 2026-12-05]',
      due: '2026-12-06',
    })
  })

  it.each([
    ['a word', '@due(amanhã)'],
    ['an impossible month and day', '@due(2026-13-45)'],
    ['a day the month does not have', '@due(2026-02-30)'],
    ['an unknown priority', '@priority(urgent)'],
    ['a priority in capitals', '@priority(HIGH)'],
    ['a key in capitals', '@Due(2026-12-05)'],
    ['spaces inside', '@due( 2026-12-05 )'],
    ['an empty value', '@due()'],
    ['a done date that is not one', '@done(ontem)'],
  ])('keeps an invalid value in the text, not as a field: %s', (_name, token) => {
    const task = one(`- [ ] tarefa ${token} fim`)
    expect(task).toEqual({ checked: false, text: `tarefa ${token} fim` })
  })

  it('takes the first valid occurrence of a key; the others stay in the text', () => {
    expect(one('- [ ] a @due(2026-12-05) @due(2026-12-06)')).toEqual({
      checked: false,
      text: 'a @due(2026-12-06)',
      due: '2026-12-05',
    })
    expect(one('- [ ] a @due(amanhã) @due(2026-12-06) @priority(low) @priority(high)')).toEqual({
      checked: false,
      text: 'a @due(amanhã) @priority(high)',
      due: '2026-12-06',
      priority: 'low',
    })
  })

  it.each([
    ['an e-mail address', '- [ ] escrever para pessoa@due(2026-12-05)'],
    ['inline code', '- [ ] usar `@due(2026-12-05)` no texto'],
    ['an inline %% comment', '- [ ] a %%@due(2026-12-05)%%'],
    ['an HTML comment', '- [ ] a <!-- @due(2026-12-05) -->'],
    ['a wikilink', '- [ ] [[Reunião @due(2026-12-05)]]'],
    ['an escape', '- [ ] a \\@due(2026-12-05)'],
    ['punctuation right after', '- [ ] a @due(2026-12-05).'],
    ['punctuation right before', '- [ ] (@due(2026-12-05))'],
    ['a code span that goes on to the next line', '- [ ] a `x @due(2026-12-05)\n  y`'],
    ['a code span that goes on over a lazy line', '> - [ ] a `x @due(2026-12-05)\npreguiçosa`'],
  ])('reads no field from %s', (_name, body) => {
    const [task] = parseTasks(body)
    expect(task).toBeDefined()
    expect(task?.due).toBeUndefined()
    expect(task?.text).toContain('@due(2026-12-05)')
  })

  it('never breaks on what a line holds', () => {
    const random = seededRandom(5)
    const fragments = [
      '@due(2026-12-05)',
      '@due(',
      ')',
      '@priority(high)',
      '@done(2026-02-29)',
      '@',
      ' ',
      '\t',
      '`',
      '%%',
      '<!--',
      '-->',
      '[[',
      ']]',
      '\\',
      'texto',
      '[x]',
    ]
    for (let run = 0; run < 3000; run++) {
      const line = `- [ ] ${compose(random, fragments, 12)}`
      const tasks = parseTasks(line)
      expect(tasks, JSON.stringify(line)).toHaveLength(1)
      const task = tasks[0]
      if (task === undefined) continue
      expect(task.raw).toBe(line)
      for (const date of [task.due, task.done])
        if (date !== undefined) expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/u)
    }
  })
})

// ---- restriction 17: rewriting one line -----------------------------------------------------

describe('setTaskChecked (restriction 17)', () => {
  it('checks the box and appends the done date after the last visible character', () => {
    expect(setTaskChecked('- [ ] a', true, TODAY)).toBe('- [x] a @done(2026-12-01)')
    expect(setTaskChecked('- [ ] a  ', true, TODAY)).toBe('- [x] a @done(2026-12-01)  ')
    expect(setTaskChecked('- [ ] a\t', true, TODAY)).toBe('- [x] a @done(2026-12-01)\t')
    expect(setTaskChecked('- [ ] a @due(2026-12-05)', true, TODAY)).toBe(
      '- [x] a @due(2026-12-05) @done(2026-12-01)',
    )
    expect(setTaskChecked('- [ ]', true, TODAY)).toBe('- [x] @done(2026-12-01)')
    expect(setTaskChecked('- [ ]   ', true, TODAY)).toBe('- [x] @done(2026-12-01)   ')
  })

  it('keeps indentation, quote, marker and spacing byte for byte', () => {
    expect(setTaskChecked('  > 1)  [ ]   a  b ', true, TODAY)).toBe(
      '  > 1)  [x]   a  b @done(2026-12-01) ',
    )
    expect(setTaskChecked('\t* [X]\tb @done(2026-11-30)', false, TODAY)).toBe('\t* [ ]\tb')
  })

  it('unchecks and removes the done date the app reads, with the space before it', () => {
    expect(setTaskChecked('- [x] a @done(2026-11-30)', false, TODAY)).toBe('- [ ] a')
    expect(setTaskChecked('- [x] a @done(2026-11-30) b', false, TODAY)).toBe('- [ ] a b')
    expect(setTaskChecked('- [x] @done(2026-11-30) b', false, TODAY)).toBe('- [ ] b')
    expect(setTaskChecked('- [X] a   @done(2026-11-30)  ', false, TODAY)).toBe('- [ ] a  ')
    expect(setTaskChecked('- [x] a @done(ontem)', false, TODAY)).toBe('- [ ] a @done(ontem)')
  })

  it('dates a task checked again with today, in place', () => {
    expect(setTaskChecked('- [ ] a @done(2026-11-30) b', true, TODAY)).toBe(
      '- [x] a @done(2026-12-01) b',
    )
  })

  it('never touches a second box on the line', () => {
    expect(setTaskChecked('- [ ] a [ ] b', true, TODAY)).toBe('- [x] a [ ] b @done(2026-12-01)')
    expect(setTaskChecked('- [ ] [x] b', true, TODAY)).toBe('- [x] [x] b @done(2026-12-01)')
    expect(setTaskChecked('- [x] [x] b', false, TODAY)).toBe('- [ ] [x] b')
    expect(setTaskChecked('- [x] [ ] b @done(2026-11-30)', false, TODAY)).toBe('- [ ] [ ] b')
  })

  it('returns the line unchanged when the box is already as asked', () => {
    expect(setTaskChecked('- [x] a', true, TODAY)).toBe('- [x] a')
    expect(setTaskChecked('- [X] a', true, TODAY)).toBe('- [X] a')
    expect(setTaskChecked('- [ ] a @done(2026-11-30)', false, TODAY)).toBe(
      '- [ ] a @done(2026-11-30)',
    )
  })

  it('refuses a line that is not a task and a date that does not exist', () => {
    expect(() => setTaskChecked('texto', true, TODAY)).toThrow()
    expect(() => setTaskChecked('- [ ](url)', true, TODAY)).toThrow()
    expect(() => setTaskChecked('- [ ] a\n- [ ] b', true, TODAY)).toThrow()
    expect(() => setTaskChecked('- [ ] a', true, '2026-02-30')).toThrow()
  })

  it('reads the line the same way parseTasks does after the change', () => {
    const checked = setTaskChecked('- [ ] a `x` @due(2026-12-05)', true, TODAY)
    expect(parseTasks(checked)).toMatchObject([
      { checked: true, done: TODAY, due: '2026-12-05', text: 'a `x`' },
    ])
  })
})

/** Task lines of every shape the reader accepts, none holding a done date it understands. */
function taskLines(seed: number, count: number): string[] {
  const random = seededRandom(seed)
  const prefixes = ['', ' ', '  ', '   ', '\t', '> ', '>', ' > > ', '  > ', '>\t']
  const markers = ['-', '*', '+', '1.', '2)', '10.', '123456789.']
  const gaps = [' ', '  ', '   ', '    ', '\t', ' \t']
  const boxes = ['[ ]', '[x]', '[X]']
  const words = [
    'estudar',
    'heaps',
    ' ',
    '  ',
    '\t',
    '@due(2026-12-05)',
    '@due(amanhã)',
    '@priority(low)',
    '@done(ontem)',
    '`código`',
    '`aberto',
    '%%c%%',
    '%%',
    '<!-- c -->',
    '[[Nota|apelido]]',
    '#tag',
    '[due:: 2026-12-05]',
    '\\@due(2026-12-05)',
    'pessoa@ex.com',
    '[ ]',
    '[x]',
    'ação',
    '😀',
  ]
  const lines: string[] = []
  while (lines.length < count) {
    const line = `${pick(random, prefixes)}${pick(random, markers)}${pick(random, gaps)}${pick(random, boxes)}${random() < 0.1 ? '' : pick(random, gaps)}${compose(random, words, 6)}`
    const [task] = parseTasks(line)
    if (task?.raw === line && task.done === undefined) lines.push(line)
  }
  return lines
}

describe('setTaskChecked: properties', () => {
  it('unchecking what it checked gives back the line, for every line without a done date', () => {
    for (const line of taskLines(17, 3000)) {
      const unchecked = setTaskChecked(line, false, TODAY)
      const checked = setTaskChecked(unchecked, true, TODAY)
      expect(setTaskChecked(checked, false, TODAY), JSON.stringify(line)).toBe(unchecked)
      const [task] = parseTasks(checked)
      expect(task, JSON.stringify(checked)).toMatchObject({ checked: true, done: TODAY })
    }
  })

  it('changes only the box and adds only the done date', () => {
    for (const line of taskLines(23, 2000)) {
      const unchecked = setTaskChecked(line, false, TODAY)
      const checked = setTaskChecked(unchecked, true, TODAY)
      const box = unchecked.indexOf('[ ]')
      expect(checked.slice(0, box)).toBe(unchecked.slice(0, box))
      expect(checked.slice(box, box + 3)).toBe('[x]')
      expect(checked.replace(' @done(2026-12-01)', '').slice(box + 3)).toBe(
        unchecked.slice(box + 3),
      )
    }
  })
})

describe('setTaskMeta (restriction 17)', () => {
  it('appends a field that is missing, after the last visible character', () => {
    expect(setTaskMeta('- [ ] a', { due: '2026-12-05' })).toBe('- [ ] a @due(2026-12-05)')
    expect(setTaskMeta('- [ ] a  ', { priority: 'high' })).toBe('- [ ] a @priority(high)  ')
    expect(setTaskMeta('- [ ] a', { due: '2026-12-05', priority: 'low' })).toBe(
      '- [ ] a @due(2026-12-05) @priority(low)',
    )
  })

  it('replaces the value of a field it reads, in place', () => {
    expect(setTaskMeta('- [ ] a @due(2026-12-05) b', { due: '2026-12-06' })).toBe(
      '- [ ] a @due(2026-12-06) b',
    )
    expect(setTaskMeta('- [ ] a @priority(low) b', { priority: 'medium' })).toBe(
      '- [ ] a @priority(medium) b',
    )
    expect(setTaskMeta('- [ ] a @due(2026-12-05) @due(2026-12-06)', { due: '2026-12-07' })).toBe(
      '- [ ] a @due(2026-12-07) @due(2026-12-06)',
    )
  })

  it('removes a field with null, leaving no double space', () => {
    expect(setTaskMeta('- [ ] a @due(2026-12-05) b', { due: null })).toBe('- [ ] a b')
    expect(setTaskMeta('- [ ] a @due(2026-12-05)', { due: null })).toBe('- [ ] a')
    expect(setTaskMeta('- [ ] a @due(2026-12-05)  ', { due: null })).toBe('- [ ] a  ')
    expect(setTaskMeta('- [ ] @priority(high) a', { priority: null })).toBe('- [ ] a')
    expect(setTaskMeta('- [ ] @due(2026-12-05)', { due: null })).toBe('- [ ]')
  })

  it('leaves fields it does not read and keys not in the patch alone', () => {
    expect(setTaskMeta('- [ ] a @due(amanhã)', { due: '2026-12-05' })).toBe(
      '- [ ] a @due(amanhã) @due(2026-12-05)',
    )
    expect(setTaskMeta('- [ ] a @due(amanhã)', { due: null })).toBe('- [ ] a @due(amanhã)')
    expect(setTaskMeta('- [x] a @due(2026-12-05) @done(2026-11-30)', { priority: 'high' })).toBe(
      '- [x] a @due(2026-12-05) @done(2026-11-30) @priority(high)',
    )
    expect(setTaskMeta('- [ ] a `@due(2026-12-05)`', { due: null })).toBe(
      '- [ ] a `@due(2026-12-05)`',
    )
    expect(setTaskMeta('- [ ] a', {})).toBe('- [ ] a')
  })

  it('refuses values the app does not write', () => {
    expect(() => setTaskMeta('- [ ] a', { due: '2026-02-30' })).toThrow()
    expect(() => setTaskMeta('- [ ] a', { due: 'amanhã' })).toThrow()
    expect(() => setTaskMeta('- [ ] a', { priority: 'urgent' as 'high' })).toThrow()
    expect(() => setTaskMeta('não é tarefa', { due: '2026-12-05' })).toThrow()
  })

  it('removing what it set gives back the line, for every line without the field', () => {
    for (const line of taskLines(31, 2000)) {
      const [task] = parseTasks(line)
      if (task?.due === undefined) {
        const set = setTaskMeta(line, { due: '2026-12-24' })
        expect(parseTasks(set)[0]?.due, JSON.stringify(set)).toBe('2026-12-24')
        expect(setTaskMeta(set, { due: null }), JSON.stringify(line)).toBe(line)
      }
      if (task?.priority === undefined) {
        const set = setTaskMeta(line, { priority: 'medium' })
        expect(parseTasks(set)[0]?.priority).toBe('medium')
        expect(setTaskMeta(set, { priority: null })).toBe(line)
      }
    }
  })
})

describe('formatTask', () => {
  it('writes an unchecked task with the fields after the text', () => {
    expect(formatTask('estudar heaps')).toBe('- [ ] estudar heaps')
    expect(formatTask('estudar heaps', { due: '2026-12-05', priority: 'high' })).toBe(
      '- [ ] estudar heaps @due(2026-12-05) @priority(high)',
    )
    expect(formatTask('  com folga  ', { priority: 'low' })).toBe('- [ ] com folga @priority(low)')
  })

  it('keeps every word on one line', () => {
    expect(formatTask('linha um\nlinha dois\r\n\r\ntrês\rquatro\u2028cinco')).toBe(
      '- [ ] linha um linha dois três quatro cinco',
    )
  })

  it('writes a text that parses back as exactly one task with that text', () => {
    for (const text of [
      '# título',
      '`código`',
      '``` cerca',
      '> citação',
      '1. item',
      '[x] caixa',
      '- traço',
      '<!-- c',
      '| a | b |',
    ]) {
      const line = formatTask(text, { due: '2026-12-05' })
      expect(parseTasks(line), text).toEqual([
        { line: 0, raw: line, checked: false, text, due: '2026-12-05', depth: 0 },
      ])
    }
  })

  it('escapes %% so that the line can never open or close an Obsidian comment', () => {
    expect(formatTask('a %%b%% c')).toBe('- [ ] a %\\%b%\\% c')
    expect(formatTask('%%%')).toBe('- [ ] %\\%\\%')
    expect(formatTask('a %%b%%')).not.toMatch(/%%/u)
  })

  it('refuses an empty text and values the app does not write', () => {
    expect(() => formatTask('')).toThrow()
    expect(() => formatTask(' \n\t ')).toThrow()
    expect(() => formatTask('a', { due: '2026-13-01' })).toThrow()
    expect(() => formatTask('a', { priority: 'alta' as 'high' })).toThrow()
  })

  it('always gives one task line for generated texts', () => {
    const random = seededRandom(11)
    const fragments = [
      'a',
      ' ',
      '\n',
      '\r\n',
      '%%',
      '%',
      '`',
      '#',
      '<!--',
      '-->',
      '[[',
      ']]',
      '\\',
      '>',
      '- ',
      '[ ]',
      '|',
      '😀',
    ]
    for (let run = 0; run < 3000; run++) {
      const text = compose(random, fragments, 10)
      if (text.trim() === '') continue
      const line = formatTask(text, { priority: 'medium' })
      expect(line).not.toMatch(/[\r\n\u2028\u2029]|%%/u)
      const tasks = parseTasks(line)
      expect(tasks, JSON.stringify(text)).toHaveLength(1)
      expect(tasks[0]).toMatchObject({ raw: line, checked: false, priority: 'medium' })
    }
  })
})

describe('parseTasks: hostile input', () => {
  // A note is untrusted. Reading its tasks, and rewriting one, must take time proportional to its
  // size: checked by how the time grows from one input to one eight times larger.
  const cases: Record<string, (scale: number) => string> = {
    'many task lines': (scale) =>
      '- [ ] estudar @due(2026-12-05) @priority(high) `x` %%c%%\n'.repeat(2000 * scale),
    'nested tasks': (scale) =>
      Array.from({ length: 250 * scale }, (_, i) => `${'  '.repeat(i % 120)}- [ ] t`).join('\n'),
    'one line of field openers': (scale) => `- [ ] ${'@due( '.repeat(10_000 * scale)}`,
    'one line of unclosed fields': (scale) => `- [ ] ${'@due(2026-12-05'.repeat(3000 * scale)}`,
    'one line of at signs': (scale) => `- [ ] ${'@'.repeat(50_000 * scale)}`,
    'quote markers before a box': (scale) => `${'> '.repeat(12_500 * scale)}- [ ] x`,
    // Each of up to 100 nesting levels looks at the rest of the line: a smaller input suffices.
    'list markers before a box': (scale) => `${'- '.repeat(1250 * scale)}[ ] x`,
    'a task line full of spans': (scale) =>
      `- [ ] ${'`a` %%b%% [[c]] <!-- d --> @due(2026-12-05) '.repeat(1000 * scale)}`,
  }
  for (const [name, build] of Object.entries(cases)) {
    it(`stays linear on ${name}`, () => {
      expectLinear(build, (body) => {
        const tasks = parseTasks(body)
        for (const task of tasks.slice(0, 5)) {
          setTaskMeta(task.raw, { due: '2026-12-06' })
          setTaskChecked(task.raw, !task.checked, TODAY)
        }
      })
    }, 30_000)
  }
})
