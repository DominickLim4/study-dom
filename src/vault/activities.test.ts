import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { activityKindOf, extractActivities, parseActivity } from './activities'
import {
  ACTIVITY_LIMITS,
  ActivityInputError,
  activityBlock,
  activityYaml,
  isActivityId,
  newActivityId,
  type NewActivity,
} from './activity-format'

const quiz = [
  '```quiz',
  'id: q-1',
  'question: Qual a complexidade da busca binária?',
  'options: ["O(n)", "O(log n)", "O(1)"]',
  'answer: 1',
  'explanation: A cada passo o intervalo cai pela metade.',
  '```',
].join('\n')

const exercise = [
  '```exercise',
  'id: e-1',
  'prompt: Devolva a soma dos elementos.',
  'lang: py',
  'entry: soma',
  'starter: "def soma(xs):\\n    pass\\n"',
  'cases: [{ args: [[1, 2, 3]], expected: 6 }, { name: vazio, args: [[]], expected: 0 }]',
  '```',
].join('\n')

const card = ['```card', 'id: c-1', 'front: O que é um heap?', 'back: Uma árvore.', '```'].join(
  '\n',
)

function only(body: string) {
  const blocks = extractActivities(body)
  expect(blocks).toHaveLength(1)
  const [block] = blocks
  if (block === undefined) throw new Error('no block')
  return block
}

function problemsOf(kind: 'quiz' | 'exercise' | 'card', yaml: string) {
  return parseActivity(kind, yaml).problems.map((problem) => `${problem.code} ${problem.where}`)
}

describe('extractActivities', () => {
  it('reads the three kinds with their positions in the body', () => {
    const body = `# Aula\n\nTexto.\n\n${quiz}\n\n${exercise}\n\n${card}\n`
    const blocks = extractActivities(body)
    expect(blocks.map((block) => block.problems)).toEqual([[], [], []])
    expect(blocks.map((block) => block.activity)).toEqual([
      {
        kind: 'quiz',
        id: 'q-1',
        question: 'Qual a complexidade da busca binária?',
        options: ['O(n)', 'O(log n)', 'O(1)'],
        answer: [1],
        multiple: false,
        explanation: 'A cada passo o intervalo cai pela metade.',
      },
      {
        kind: 'exercise',
        id: 'e-1',
        prompt: 'Devolva a soma dos elementos.',
        lang: 'py',
        entry: 'soma',
        starter: 'def soma(xs):\n    pass\n',
        cases: [
          { args: [[1, 2, 3]], expected: 6 },
          { name: 'vazio', args: [[]], expected: 0 },
        ],
      },
      { kind: 'card', id: 'c-1', front: 'O que é um heap?', back: 'Uma árvore.' },
    ])
    const [first, , last] = blocks
    expect(body.slice(first?.start, first?.end)).toBe(`${quiz}\n`)
    expect(first?.line).toBe(4)
    expect(body.slice(last?.contentStart, last?.contentEnd)).toBe(
      'id: c-1\nfront: O que é um heap?\nback: Uma árvore.\n',
    )
    expect(last?.end).toBe(body.length)
    expect(last?.line).toBe(body.split('\n').indexOf('```card'))
  })

  it('ignores other fences, longer info strings and blocks inside other code', () => {
    const body = [
      '```py',
      'print(1)',
      '```',
      '````md',
      quiz,
      '````',
      '```Quiz',
      'id: x',
      '```',
      '~~~card extra words',
      'id: c-2',
      'front: a',
      'back: b',
      '~~~',
    ].join('\n')
    const block = only(body)
    expect(block.activity).toEqual({ kind: 'card', id: 'c-2', front: 'a', back: 'b' })
  })

  it('reads CRLF bodies and indented fences', () => {
    const block = only(
      `Texto\r\n\r\n  \`\`\`card\r\n  id: c-1\r\n  front: a\r\n  back: b\r\n  \`\`\`\r\n`,
    )
    expect(block.activity).toEqual({ kind: 'card', id: 'c-1', front: 'a', back: 'b' })
    expect(block.line).toBe(2)
  })

  it('reports blocks inside lists or quotes, and blocks never closed', () => {
    const nested = extractActivities(
      `- item\n\n  ${card.replaceAll('\n', '\n  ')}\n\n> ${card.replaceAll('\n', '\n> ')}\n`,
    )
    expect(nested.map((block) => block.problems.map((p) => p.code))).toEqual([
      ['nested'],
      ['nested'],
    ])
    expect(nested.every((block) => block.activity === undefined)).toBe(true)
    const open = only('```card\nid: c-1\nfront: a\nback: b\n')
    expect(open.problems.map((p) => p.code)).toEqual(['unclosed'])
    expect(open.activity).toBeUndefined()
  })

  it('keeps the first of two blocks with the same id and reports the second', () => {
    const body = `${card}\n\n${card.replace('Uma árvore.', 'Outra.')}\n\n${quiz}\n`
    const blocks = extractActivities(body)
    expect(blocks.map((block) => block.activity?.id)).toEqual(['c-1', undefined, 'q-1'])
    expect(blocks[1]?.id).toBe('c-1')
    expect(blocks[1]?.problems.map((p) => p.code)).toEqual(['duplicate-id'])
  })

  it('a broken block with an id still claims it', () => {
    const broken = '```card\nid: c-1\nfront: a\n```'
    const blocks = extractActivities(`${broken}\n\n${card}\n`)
    expect(blocks.map((block) => block.problems.map((p) => p.code))).toEqual([
      ['shape'],
      ['duplicate-id'],
    ])
  })

  it('stops reading after the limit of blocks', () => {
    const many = Array.from(
      { length: ACTIVITY_LIMITS.maxBlocks + 2 },
      (_, index) => `\`\`\`card\nid: c-${String(index)}\nfront: a\nback: b\n\`\`\``,
    ).join('\n\n')
    const blocks = extractActivities(many)
    expect(blocks.filter((block) => block.activity !== undefined)).toHaveLength(
      ACTIVITY_LIMITS.maxBlocks,
    )
    expect(blocks.at(-1)?.problems.map((p) => p.code)).toEqual(['limit'])
  })

  it('never throws on hostile bodies', () => {
    const bodies = [
      '```quiz\n' + 'a: &a [' + '*a,'.repeat(10) + ']\n```',
      '```quiz\n- 1\n- 2\n```',
      '```quiz\n```',
      '```card\n{{{{\n```',
      '```exercise\n' + 'x'.repeat(ACTIVITY_LIMITS.maxBlockBytes + 1) + '\n```',
      '```quiz\nid: q\nquestion: a\noptions: [a, b]\nanswer: 1\nanswer: 0\n```',
    ]
    for (const body of bodies) {
      const block = only(body)
      expect(block.activity).toBeUndefined()
      expect(block.problems.length).toBeGreaterThan(0)
    }
    // A tag the core schema does not know is only text.
    expect(only('```card\nid: c\nfront: !!js/function "x"\nback: b\n```').activity).toMatchObject({
      front: 'x',
    })
  })
})

describe('parseActivity', () => {
  it('reads answers as one index or a list, within the options', () => {
    const base = 'id: q\nquestion: Q\noptions: [a, b, c]\n'
    expect(parseActivity('quiz', `${base}answer: [2, 0]\n`).activity).toMatchObject({
      answer: [0, 2],
      multiple: true,
    })
    expect(problemsOf('quiz', `${base}answer: 3\n`)).toEqual(['shape answer'])
    expect(problemsOf('quiz', `${base}answer: -1\n`)).toEqual(['shape answer'])
    expect(problemsOf('quiz', `${base}answer: [1, 1]\n`)).toEqual(['shape answer'])
    expect(problemsOf('quiz', `${base}answer: []\n`)).toEqual(['shape answer'])
    expect(problemsOf('quiz', `${base}answer: "1"\n`)).toEqual(['shape answer'])
    expect(problemsOf('quiz', `${base}answer: 1.5\n`)).toEqual(['shape answer'])
    expect(problemsOf('quiz', base)).toEqual(['shape answer'])
    expect(problemsOf('quiz', 'id: q\nquestion: Q\noptions: [a]\nanswer: 0\n')).toEqual([
      'shape options',
    ])
    expect(problemsOf('quiz', 'id: q\nquestion: Q\noptions: [a, {b: 1}]\nanswer: 0\n')).toEqual([
      'shape options.1',
    ])
    expect(problemsOf('quiz', 'id: q\noptions: [1, 2]\nanswer: 0\nexplanation: 5\n')).toEqual([
      'shape question',
      'shape explanation',
    ])
  })

  it('checks exercises by the rules of problems', () => {
    const base = 'id: e\nprompt: P\nlang: ts\n'
    expect(
      problemsOf('exercise', `${base}entry: class\ncases: [{args: [], expected: 1}]\n`),
    ).toEqual(['shape entry'])
    expect(
      problemsOf(
        'exercise',
        'id: e\nprompt: P\nlang: rb\nentry: f\ncases: [{args: [], expected: 1}]\n',
      ),
    ).toEqual(['shape lang'])
    expect(problemsOf('exercise', `${base}entry: f\ncases: []\n`)).toEqual(['shape cases'])
    expect(problemsOf('exercise', `${base}entry: f\ncases: [{args: 1, expected: 1}]\n`)).toEqual([
      'shape cases.0',
    ])
    expect(problemsOf('exercise', `${base}entry: f\ncases: [{args: []}]\n`)).toEqual([
      'shape cases.0',
    ])
    expect(problemsOf('exercise', `${base}entry: f\ncases: [[1]]\n`)).toEqual(['shape cases.0'])
    expect(
      problemsOf('exercise', `${base}entry: f\ncases: [{args: [], expected: 1, name: [x]}]\n`),
    ).toEqual(['shape cases.0.name'])
    const deep = `${'['.repeat(70)}${']'.repeat(70)}`
    expect(
      problemsOf('exercise', `${base}entry: f\ncases: [{args: [${deep}], expected: 1}]\n`),
    ).toEqual(['shape cases.0'])
    expect(
      problemsOf('exercise', `${base}entry: f\ncases: [{args: [.nan], expected: 1}]\n`),
    ).toEqual(['shape cases.0'])
  })

  it('keeps unknown fields out of the way', () => {
    expect(
      parseActivity('card', 'id: c\nfront: a\nback: b\nhint: x\nnested: {a: 1}\n').activity,
    ).toEqual({
      kind: 'card',
      id: 'c',
      front: 'a',
      back: 'b',
    })
  })

  it('needs a usable id', () => {
    expect(problemsOf('card', 'front: a\nback: b\n')).toEqual(['id id'])
    expect(problemsOf('card', 'id: 12\nfront: a\nback: b\n')).toEqual(['id id'])
    expect(problemsOf('card', 'id: "a b"\nfront: a\nback: b\n')).toEqual(['id id'])
    expect(parseActivity('card', 'id: "a b"\nfront: a\nback: b\n').id).toBeUndefined()
    expect(isActivityId('x'.repeat(ACTIVITY_LIMITS.maxIdLength + 1))).toBe(false)
    expect(isActivityId(newActivityId('quiz'))).toBe(true)
  })
})

describe('activityKindOf', () => {
  it('takes the first word of the info string', () => {
    expect(activityKindOf('quiz')).toBe('quiz')
    expect(activityKindOf('card\tx')).toBe('card')
    expect(activityKindOf('cards')).toBeNull()
    expect(activityKindOf('')).toBeNull()
  })
})

describe('activityBlock', () => {
  const awkward = [
    'O que é: um heap?',
    'a # não é comentário',
    '"aspas" e \'apóstrofos\'',
    'linha 1\nlinha 2',
    '  espaços nas pontas  ',
    'true',
    '123',
    'null',
    '- começa com hífen',
    'vírgula, no meio',
    '[colchetes] {chaves}',
    '`crase` e ```cerca```',
    'emoji 🧠 e acentuação ção',
    '\\ barra invertida \\n',
    '@arroba e %por cento',
    'Texto simples',
  ]

  function roundTrip(activity: NewActivity) {
    const block = activityBlock(activity)
    const [read] = extractActivities(`Antes\n\n${block}\nDepois\n`)
    expect(read?.problems).toEqual([])
    return read?.activity
  }

  it('writes cards that read back exactly, whatever the text', () => {
    for (const text of awkward) {
      if (text.trim() === '') continue
      expect(roundTrip({ kind: 'card', id: 'c-1', front: text, back: `${text} (verso)` })).toEqual({
        kind: 'card',
        id: 'c-1',
        front: text,
        back: `${text} (verso)`,
      })
    }
  })

  it('writes quizzes and exercises that read back exactly', () => {
    expect(
      roundTrip({
        kind: 'quiz',
        id: 'q-1',
        question: 'Qual?',
        options: awkward.slice(0, ACTIVITY_LIMITS.maxOptions),
        answer: [3, 1],
        explanation: 'Porque: sim',
      }),
    ).toEqual({
      kind: 'quiz',
      id: 'q-1',
      question: 'Qual?',
      options: awkward.slice(0, ACTIVITY_LIMITS.maxOptions),
      answer: [1, 3],
      multiple: true,
      explanation: 'Porque: sim',
    })
  })

  it('writes exercises that read back exactly', () => {
    const activity = {
      kind: 'exercise' as const,
      id: 'e-1',
      prompt: 'Some: tudo',
      lang: 'js' as const,
      entry: 'soma',
      starter: 'function soma(xs) {\n  // ```\n}\n',
      cases: [
        { args: [[1, 2]], expected: 3 },
        { name: 'objeto, com vírgula', args: [{ 'a: b': '#x', n: null }], expected: [true, 'x'] },
      ],
    }
    expect(roundTrip(activity)).toEqual(activity)
    expect(parse(activityYaml(activity))).toMatchObject({ id: 'e-1', lang: 'js' })
  })

  it('makes a new id unless told to leave it out', () => {
    const block = activityBlock({ kind: 'card', front: 'a', back: 'b' })
    expect(block).toMatch(/^```card\nid: c-[0-9A-Z]{26}\nfront: a\nback: b\n```\n$/u)
    expect(activityYaml({ kind: 'card', front: 'a', back: 'b' }, { withId: false })).toBe(
      'front: a\nback: b\n',
    )
  })

  it('refuses what the format cannot hold', () => {
    const bad: NewActivity[] = [
      { kind: 'card', front: '', back: 'b' },
      { kind: 'card', id: 'a b', front: 'a', back: 'b' },
      { kind: 'quiz', question: 'q', options: ['a'], answer: 0 },
      { kind: 'quiz', question: 'q', options: ['a', 'b'], answer: 2 },
      {
        kind: 'exercise',
        prompt: 'p',
        lang: 'rb' as 'py',
        entry: 'f',
        cases: [{ args: [], expected: 1 }],
      },
      {
        kind: 'exercise',
        prompt: 'p',
        lang: 'py',
        entry: 'def',
        cases: [{ args: [], expected: 1 }],
      },
      { kind: 'exercise', prompt: 'p', lang: 'py', entry: 'f', cases: [] },
      {
        kind: 'exercise',
        prompt: 'p',
        lang: 'py',
        entry: 'f',
        cases: [{ args: [Number.NaN], expected: 1 }],
      },
      {
        kind: 'exercise',
        prompt: 'p',
        lang: 'py',
        entry: 'f',
        starter: 'x'.repeat(ACTIVITY_LIMITS.maxStarterLength + 1),
        cases: [{ args: [], expected: 1 }],
      },
    ]
    for (const activity of bad) expect(() => activityBlock(activity)).toThrow(ActivityInputError)
  })
})

describe('cards with images', () => {
  it('reads a side that is text, an image, or both', () => {
    const read = (yaml: string) => parseActivity('card', yaml)
    expect(read('id: c\nfront_image: media/a.gif\nback: b\n')).toEqual({
      id: 'c',
      problems: [],
      activity: { kind: 'card', id: 'c', front: '', back: 'b', frontImage: 'media/a.gif' },
    })
    expect(
      read('id: c\nfront: ""\nfront_image: media/a.png\nback: b\nback_image: media/b.svg\n')
        .activity,
    ).toEqual({
      kind: 'card',
      id: 'c',
      front: '',
      back: 'b',
      frontImage: 'media/a.png',
      backImage: 'media/b.svg',
    })
    expect(problemsOf('card', 'id: c\nfront_image: 3\nback: b\n')).toEqual(['shape front_image'])
    expect(problemsOf('card', 'id: c\nfront_image: "a\\nb"\nback: b\n')).toEqual([
      'shape front_image',
    ])
    expect(problemsOf('card', 'id: c\nback_image: media/a.png\n')).toEqual(['shape front'])
  })

  it('writes images that read back exactly, and refuses a side with nothing', () => {
    const block = activityBlock({
      kind: 'card',
      id: 'c-1',
      front: 'Pergunta',
      frontImage: 'media/foto 1.png',
      backImage: 'media/b.gif',
    })
    expect(block).toBe(
      '```card\nid: c-1\nfront: Pergunta\nfront_image: media/foto 1.png\nback_image: media/b.gif\n```\n',
    )
    expect(extractActivities(block)[0]?.activity).toEqual({
      kind: 'card',
      id: 'c-1',
      front: 'Pergunta',
      back: '',
      frontImage: 'media/foto 1.png',
      backImage: 'media/b.gif',
    })
    expect(() => activityBlock({ kind: 'card', front: 'a', back: '  ' })).toThrow(
      ActivityInputError,
    )
    expect(() => activityBlock({ kind: 'card', front: 'a', backImage: 'media/a\nb.png' })).toThrow(
      ActivityInputError,
    )
  })
})
