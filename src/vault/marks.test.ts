import { describe, expect, it } from 'vitest'
import { newMarkChangeEvent, newMarkEvent, type MarkAnchor } from './log/events'
import {
  MARK_COLORS,
  anchorAt,
  findAnchor,
  lessonMarks,
  markColorOf,
  paintMarks,
  trimRange,
} from './marks'

const DEVICE = 'mac-a1'
const OTHER = 'win-b2'
const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 10, minute))

const LESSON = [
  'Busca em largura visita os vizinhos de um nó antes de ir mais fundo.',
  'Ela usa uma fila: o primeiro que entra é o primeiro que sai.',
  'Busca em profundidade usa uma pilha.',
  'Ela usa uma fila? Não: uma pilha, ou a recursão.',
].join('\n')

function quote(text: string, passage: string, occurrence = 0): MarkAnchor {
  let start = -1
  for (let n = 0; n <= occurrence; n++) start = text.indexOf(passage, start + 1)
  if (start === -1) throw new Error(`"${passage}" is not in the text`)
  return anchorAt(text, start, start + passage.length)
}

function placed(text: string, anchor: MarkAnchor): string | null {
  const range = findAnchor(text, anchor)
  return range === null ? null : text.slice(range.start, range.end)
}

describe('anchorAt', () => {
  it('keeps the passage, a little text on each side and where it began', () => {
    const anchor = quote(LESSON, 'uma fila')
    expect(anchor.exact).toBe('uma fila')
    expect(anchor.start).toBe(LESSON.indexOf('uma fila'))
    expect(anchor.prefix).toBe(LESSON.slice(anchor.start - 32, anchor.start))
    expect(anchor.suffix).toBe(LESSON.slice(anchor.start + 8, anchor.start + 8 + 32))
  })

  it('keeps less context at the edges of the text', () => {
    const anchor = quote(LESSON, 'Busca em largura')
    expect(anchor.prefix).toBe('')
    const last = quote(LESSON, 'a recursão.')
    expect(last.suffix).toBe('')
  })
})

describe('trimRange', () => {
  it('leaves out the spaces and line breaks at the edges of a selection', () => {
    const text = 'um  dois \n três'
    expect(trimRange(text, 2, 10)).toEqual({ start: 4, end: 8 })
    expect(trimRange(text, 3, 4)).toBeNull()
  })
})

describe('findAnchor', () => {
  it('finds the passage where it was', () => {
    expect(placed(LESSON, quote(LESSON, 'o primeiro que entra'))).toBe('o primeiro que entra')
  })

  it('finds it again after text is added or removed before it, and after it', () => {
    const anchor = quote(LESSON, 'uma pilha.')
    const before = `Introdução nova, com bastante texto.\n${LESSON.replace('vizinhos de', 'vizinhos diretos de')}`
    const range = findAnchor(before, anchor)
    expect(range).not.toBeNull()
    expect(before.slice(range?.start, range?.end)).toBe('uma pilha.')
    expect(range?.start).toBe(before.indexOf('uma pilha.'))
    const after = `${LESSON}\nE mais um parágrafo no fim, que não muda nada.`
    expect(placed(after, anchor)).toBe('uma pilha.')
  })

  it('tells repeated text apart by what is around it, not by the first occurrence', () => {
    // "Ela usa uma fila" is written twice; the mark is on the second one.
    const anchor = quote(LESSON, 'Ela usa uma fila', 1)
    const range = findAnchor(LESSON, anchor)
    expect(range?.start).toBe(LESSON.lastIndexOf('Ela usa uma fila'))
    // Still the second after the text before both moved.
    const moved = `Prefácio.\n\n${LESSON}`
    expect(findAnchor(moved, anchor)?.start).toBe(moved.lastIndexOf('Ela usa uma fila'))
  })

  it('takes the occurrence nearest to where the passage was when the context says nothing', () => {
    const text = 'abc fila abc\nabc fila abc\nabc fila abc'
    const anchor = { exact: 'fila', prefix: '', suffix: '', start: 17 }
    expect(findAnchor(text, anchor)?.start).toBe(text.indexOf('fila', 10))
  })

  it('finds a passage that was edited inside (a word fixed or changed)', () => {
    const anchor = quote(LESSON, 'visita os vizinhos de um nó antes de ir mais fundo')
    const edited = LESSON.replace('visita os vizinhos', 'visita todos os vizinhos')
    expect(placed(edited, anchor)).toBe('visita todos os vizinhos de um nó antes de ir mais fundo')
    const fixed = LESSON.replace('mais fundo', 'mais fundo,')
    expect(placed(fixed, anchor)).toBe('visita os vizinhos de um nó antes de ir mais fundo')
  })

  it('gives up on a passage that is gone or rewritten', () => {
    const anchor = quote(LESSON, 'o primeiro que entra é o primeiro que sai')
    const gone = LESSON.replace('Ela usa uma fila: o primeiro que entra é o primeiro que sai.', '')
    expect(findAnchor(gone, anchor)).toBeNull()
    const rewritten = LESSON.replace(
      'o primeiro que entra é o primeiro que sai',
      'quem chega antes também é atendido antes',
    )
    expect(findAnchor(rewritten, anchor)).toBeNull()
  })

  it('never stretches a short passage over unrelated text', () => {
    const anchor = quote(LESSON, 'pilha')
    expect(findAnchor(LESSON.replaceAll('pilha', 'stack'), anchor)).toBeNull()
  })
})

describe('lessonMarks', () => {
  const anchor = quote(LESSON, 'uma fila')
  const add = (minute: number, color = 'yellow', device = DEVICE) =>
    newMarkEvent({ lesson: 'L1', course: 'C1', anchor, color }, device, at(minute))

  it('is each mark with its last colour and comment, oldest first', () => {
    const first = add(1)
    const second = add(2, 'green')
    const events = [
      second,
      first,
      newMarkChangeEvent({ mark: first.id, lesson: 'L1', comment: 'FIFO, lembrar' }, DEVICE, at(3)),
      newMarkChangeEvent({ mark: first.id, lesson: 'L1', color: 'blue' }, DEVICE, at(4)),
    ]
    const marks = lessonMarks(events, 'L1')
    expect(marks.map((mark) => [mark.id, mark.color, mark.comment])).toEqual([
      [first.id, 'blue', 'FIFO, lembrar'],
      [second.id, 'green', null],
    ])
  })

  it('takes the last change of each field, whatever order the devices wrote them in', () => {
    const mark = add(1)
    const fromOther = newMarkChangeEvent(
      { mark: mark.id, lesson: 'L1', color: 'pink' },
      OTHER,
      at(5),
    )
    const fromHere = newMarkChangeEvent(
      { mark: mark.id, lesson: 'L1', color: 'green', comment: 'aqui' },
      DEVICE,
      at(4),
    )
    for (const order of [
      [mark, fromHere, fromOther],
      [fromOther, mark, fromHere],
      [fromHere, fromOther, mark],
    ]) {
      const [only] = lessonMarks(order, 'L1')
      expect(only?.color).toBe('pink')
      expect(only?.comment).toBe('aqui')
    }
  })

  it('leaves out removed marks and brings back the ones restored afterwards', () => {
    const mark = add(1)
    const removed = newMarkChangeEvent(
      { mark: mark.id, lesson: 'L1', removed: true },
      DEVICE,
      at(2),
    )
    expect(lessonMarks([mark, removed], 'L1')).toEqual([])
    const restored = newMarkChangeEvent(
      { mark: mark.id, lesson: 'L1', removed: false },
      DEVICE,
      at(3),
    )
    expect(lessonMarks([mark, removed, restored], 'L1').map((m) => m.id)).toEqual([mark.id])
    // A removal on one computer after an edit on the other: removed.
    const edit = newMarkChangeEvent({ mark: mark.id, lesson: 'L1', color: 'blue' }, OTHER, at(2))
    const later = newMarkChangeEvent({ mark: mark.id, lesson: 'L1', removed: true }, DEVICE, at(4))
    expect(lessonMarks([mark, edit, later], 'L1')).toEqual([])
  })

  it('applies a change that sorts before its mark (a clock behind, or the same instant)', () => {
    // Another computer's clock runs behind: its change has an earlier time than the mark.
    const mark = add(5)
    const behind = newMarkChangeEvent(
      { mark: mark.id, lesson: 'L1', comment: 'do outro', color: 'blue' },
      OTHER,
      at(1),
    )
    const [shown] = lessonMarks([mark, behind], 'L1')
    expect([shown?.color, shown?.comment]).toEqual(['blue', 'do outro'])

    // The same instant, and an id that sorts before the mark's (a frozen clock).
    const same = add(7)
    const change = {
      ...newMarkChangeEvent(
        { mark: same.id, lesson: 'L1', comment: 'mesmo instante' },
        DEVICE,
        at(7),
      ),
      id: '00000000000000000000000000',
    }
    expect(change.id < same.id).toBe(true)
    expect(lessonMarks([same, change], 'L1')[0]?.comment).toBe('mesmo instante')

    // A removal, and its undo, both behind the mark: the undo still wins over the removal.
    const removed = newMarkChangeEvent({ mark: mark.id, lesson: 'L1', removed: true }, OTHER, at(2))
    expect(lessonMarks([mark, removed], 'L1')).toEqual([])
    const restored = newMarkChangeEvent(
      { mark: mark.id, lesson: 'L1', removed: false },
      OTHER,
      at(3),
    )
    expect(lessonMarks([restored, mark, removed], 'L1').map((m) => m.id)).toEqual([mark.id])
  })

  it('keeps marks made on two computers for the same passage as two marks', () => {
    const here = add(1)
    const there = add(1, 'green', OTHER)
    expect(lessonMarks([here, there], 'L1')).toHaveLength(2)
  })

  it('counts a copy of an event once and ignores changes to marks it does not have', () => {
    const mark = add(1)
    const orphanChange = newMarkChangeEvent(
      { mark: add(9).id, lesson: 'L1', color: 'blue' },
      DEVICE,
      at(10),
    )
    expect(lessonMarks([mark, { ...mark }, orphanChange], 'L1')).toHaveLength(1)
  })

  it('only gives the marks of the lesson asked for', () => {
    const other = newMarkEvent(
      { lesson: 'L2', course: 'C1', anchor, color: 'yellow' },
      DEVICE,
      at(1),
    )
    expect(lessonMarks([add(1), other], 'L2').map((mark) => mark.id)).toEqual([other.id])
  })
})

describe('markColorOf', () => {
  it('draws a colour this version does not know in the first one', () => {
    expect(markColorOf('green')).toBe('green')
    expect(markColorOf('turquoise')).toBe(MARK_COLORS[0])
  })
})

describe('paintMarks', () => {
  it('draws separate marks as they are', () => {
    expect(
      paintMarks([
        { key: 'a', start: 0, end: 5, color: 'yellow' },
        { key: 'b', start: 8, end: 10, color: 'green' },
      ]),
    ).toEqual([
      { start: 0, end: 5, key: 'a', keys: ['a'], color: 'yellow' },
      { start: 8, end: 10, key: 'b', keys: ['b'], color: 'green' },
    ])
  })

  it('draws the newer of two overlapping marks on top, keeping both under it', () => {
    // 'b' is newer (later in the list): its colour shows where both are.
    expect(
      paintMarks([
        { key: 'a', start: 0, end: 10, color: 'yellow' },
        { key: 'b', start: 5, end: 15, color: 'green' },
      ]),
    ).toEqual([
      { start: 0, end: 5, key: 'a', keys: ['a'], color: 'yellow' },
      { start: 5, end: 15, key: 'b', keys: ['a', 'b'], color: 'green' },
    ])
  })

  it('draws an older mark around a newer one inside it in three runs', () => {
    expect(
      paintMarks([
        { key: 'a', start: 0, end: 20, color: 'yellow' },
        { key: 'b', start: 5, end: 10, color: 'blue' },
      ]).map((run) => [run.start, run.end, run.key]),
    ).toEqual([
      [0, 5, 'a'],
      [5, 10, 'b'],
      [10, 20, 'a'],
    ])
  })
})
