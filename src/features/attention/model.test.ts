import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ATTENTION,
  clampAttentionMinutes,
  parseAttentionPrefs,
  patchAttentionPrefs,
} from './prefs'
import { noteReturn, nudgeDue, startPresence, wholeMinutes } from './presence'
import {
  breakStep,
  currentPart,
  finishPart,
  makeStep,
  parseStep,
  partsFrom,
  partsText,
  stepKey,
} from './steps'

const MIN = 60_000
const T0 = Date.UTC(2026, 11, 3, 10, 0)

describe('attention preferences', () => {
  it('reads defaults for anything missing or wrong, and keeps the mode off without its button', () => {
    expect(parseAttentionPrefs(undefined)).toEqual(DEFAULT_ATTENTION)
    expect(DEFAULT_ATTENTION).toMatchObject({ shown: false, on: false, nudge: false, lean: true })
    expect(parseAttentionPrefs({ shown: true, on: true, resumeMinutes: '7', nudge: 1 })).toEqual({
      ...DEFAULT_ATTENTION,
      shown: true,
      on: true,
    })
    expect(parseAttentionPrefs({ shown: false, on: true }).on).toBe(false)
    expect(
      patchAttentionPrefs({ ...DEFAULT_ATTENTION, shown: true, on: true }, { shown: false }),
    ).toMatchObject({ shown: false, on: false })
    expect(clampAttentionMinutes(0, 5)).toBe(1)
    expect(clampAttentionMinutes(500, 5)).toBe(120)
    expect(clampAttentionMinutes(7.4, 5)).toBe(7)
    expect(clampAttentionMinutes(Number.NaN, 5)).toBe(5)
  })
})

describe('the next step', () => {
  it('is typed or taken from a task, and broken into parts of which one shows', () => {
    expect(makeStep('   ', { kind: 'typed' }, new Date(T0))).toBeNull()
    const typed = makeStep('  Ler   o capítulo 3 ', { kind: 'typed' }, new Date(T0))
    expect(typed).toMatchObject({ text: 'Ler o capítulo 3', parts: [], at: 0 })
    if (typed === null) throw new Error('expected a step')
    expect(currentPart(typed)).toBeNull()
    expect(finishPart(typed)).toEqual({ kind: 'finished', task: null })

    const source = {
      kind: 'task',
      path: 'notes/a.md',
      line: 2,
      raw: '- [ ] Grafos',
      title: 'a',
    } as const
    const task = makeStep('Grafos', source, new Date(T0))
    if (task === null) throw new Error('expected a step')
    const parts = partsFrom('Abrir a aula\n\n  Ler a definição \nFazer o exercício\n')
    expect(parts).toEqual(['Abrir a aula', 'Ler a definição', 'Fazer o exercício'])
    let broken = breakStep(task, parts)
    expect(currentPart(broken)).toEqual({ text: 'Abrir a aula', number: 1, of: 3 })
    expect(partsText(broken)).toBe('Abrir a aula\nLer a definição\nFazer o exercício')
    let done = finishPart(broken)
    if (done.kind !== 'next-part') throw new Error('expected the next part')
    broken = done.step
    expect(currentPart(broken)).toMatchObject({ number: 2, of: 3 })
    done = finishPart({ ...broken, at: 2 })
    expect(done).toEqual({ kind: 'finished', task: source })
  })

  it('reads back only steps it wrote, mending what it can', () => {
    const step = makeStep('Grafos', { kind: 'typed' }, new Date(T0))
    expect(parseStep(JSON.parse(JSON.stringify(step)))).toEqual(step)
    expect(parseStep(null)).toBeNull()
    expect(parseStep({ ...step, text: ' ' })).toBeNull()
    expect(parseStep({ ...step, since: 'ontem' })).toBeNull()
    expect(parseStep({ ...step, source: { kind: 'task', path: 'a.md' } })).toBeNull()
    expect(parseStep({ ...step, parts: ['a', 3, ' ', 'b'], at: 9 })).toMatchObject({
      parts: ['a', 'b'],
      at: 0,
    })
    const fromTask = {
      ...step,
      source: { kind: 'task', path: 'a.md', line: 1, raw: '- [ ] x', title: 'a', extra: 1 },
    }
    expect(parseStep(fromTask)?.source).toEqual({
      kind: 'task',
      path: 'a.md',
      line: 1,
      raw: '- [ ] x',
      title: 'a',
    })
    expect(stepKey('v1')).toBe('attention-step:v1')
  })
})

describe('coming back (T3)', () => {
  it('tells an absence once, and never when the person came back by typing', () => {
    let presence = startPresence(T0)
    // Back after 2 minutes: too short to tell.
    let result = noteReturn(presence, T0 + 2 * MIN, 'visible', 5 * MIN)
    expect(result.awayMs).toBeNull()
    presence = result.presence
    // Back after 6 more minutes: told once.
    result = noteReturn(presence, T0 + 8 * MIN, 'visible', 5 * MIN)
    expect(result.awayMs).toBe(6 * MIN)
    presence = result.presence
    expect(noteReturn(presence, T0 + 8 * MIN + 10, 'input', 5 * MIN).awayMs).toBeNull()
    // A new absence ended by typing is let go, and not told later either.
    result = noteReturn(presence, T0 + 20 * MIN, 'typing', 5 * MIN)
    expect(result.awayMs).toBeNull()
    expect(noteReturn(result.presence, T0 + 20 * MIN + 5, 'input', 5 * MIN).awayMs).toBeNull()
  })

  it('asks the gentle question once per idle period, only in sight', () => {
    let presence = startPresence(T0)
    expect(nudgeDue(presence, T0 + 9 * MIN, true, 10 * MIN).due).toBe(false)
    expect(nudgeDue(presence, T0 + 10 * MIN, false, 10 * MIN).due).toBe(false)
    const first = nudgeDue(presence, T0 + 10 * MIN, true, 10 * MIN)
    expect(first.due).toBe(true)
    presence = first.presence
    expect(nudgeDue(presence, T0 + 30 * MIN, true, 10 * MIN).due).toBe(false)
    presence = noteReturn(presence, T0 + 31 * MIN, 'input', 5 * MIN).presence
    expect(nudgeDue(presence, T0 + 41 * MIN, true, 10 * MIN).due).toBe(true)
    expect(wholeMinutes(30_000)).toBe(1)
    expect(wholeMinutes(7.9 * MIN)).toBe(7)
  })
})
