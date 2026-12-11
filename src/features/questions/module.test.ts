import { afterAll, afterEach, describe, expect, it } from 'vitest'
import {
  createModuleRegistry,
  installNavigation,
  moduleSlug,
  type ModuleLocation,
  type Place,
} from '@/kernel'
import { closeDialog, currentDialog } from './dialog-requests'
import { questionsModule, type QuestionsLocation } from './module'

// Questões' addresses are the ones the app wrote before it became a module ('#/questions',
// '#/questions/tema/<path of the topic's note, segment by segment>'): the shell decodes the segments
// below '/questions' and encodes them back; this module reads and writes them.

function location(): ModuleLocation<QuestionsLocation> {
  const route = questionsModule.route
  if (route === undefined) throw new Error('Questões has a route')
  return route.location as ModuleLocation<QuestionsLocation>
}

const parse = (path: readonly string[], query = '') => location().parse(path, query)
const format = (at: QuestionsLocation) => location().format(at)
const BANK: QuestionsLocation = { topic: null }

describe('Questões as a module', () => {
  it('keeps its id, its URL segment, its name and its folder', () => {
    expect(questionsModule.id).toBe('questions')
    expect(moduleSlug(questionsModule)).toBe('questions')
    expect(questionsModule.label).toBe('Questões')
    expect(questionsModule.folders).toEqual(['questions'])
    expect(() => createModuleRegistry([questionsModule], { slugs: [], areas: [] })).not.toThrow()
  })

  it('writes the bank and each topic as the app always wrote them, and reads them back', () => {
    expect(format(BANK)).toEqual({ path: [], query: '' })
    expect(format({ topic: 'questions/Direito Penal.md' })).toEqual({
      path: ['tema', 'questions', 'Direito Penal.md'],
      query: '',
    })
    const places: QuestionsLocation[] = [
      BANK,
      { topic: 'questions/Direito Penal.md' },
      { topic: 'questions/Informática/Redes & IP (2).md' },
      // A lesson of a course with questions is a topic too.
      { topic: 'courses/Go/m1/aula.md' },
    ]
    for (const place of places) expect(parse(format(place).path)).toEqual(place)
  })

  it('reads a topic whose path came as one segment with its slashes encoded', () => {
    expect(parse(['tema', 'questions/A b.md'])).toEqual({ topic: 'questions/A b.md' })
  })

  it('opens the bank for anything that is not a note of the vault under "tema"', () => {
    expect(parse([])).toEqual(BANK)
    expect(parse(['tema'])).toEqual(BANK)
    expect(parse(['tema', 'questions', 'foto.png'])).toEqual(BANK)
    expect(parse(['tema', '../x.md'])).toEqual(BANK)
    expect(parse(['tema', 'questions', '..', '..', 'x.md'])).toEqual(BANK)
    expect(parse(['outra', 'questions', 'a.md'])).toEqual(BANK)
    expect(parse(['questions', 'a.md'])).toEqual(BANK)
    // What comes after '?' means nothing to Questões.
    expect(parse([], 'x=1')).toEqual(BANK)
    expect(format(parse(['tema', 'questions', 'a.md'], 'x=1'))).toEqual({
      path: ['tema', 'questions', 'a.md'],
      query: '',
    })
  })

  it('stays out of the palette’s recent places, as before', () => {
    expect(location().recentKey?.(BANK)).toBeNull()
    expect(location().recentKey?.({ topic: 'questions/Redes.md' })).toBeNull()
  })

  it('lets its guide start by itself on the bank, never on a topic', () => {
    expect(location().startsTour?.(BANK)).toBe(true)
    expect(location().startsTour?.({ topic: 'questions/Redes.md' })).toBe(false)
  })

  it('declares the palette’s five commands of the area, as the app had them', () => {
    const commands = questionsModule.commands ?? []
    expect(commands.map(({ id, group, area }) => ({ id, group, area }))).toEqual([
      { id: 'nav.questions', group: 'navigation', area: true },
      { id: 'questions.new', group: undefined, area: true },
      { id: 'questions.newTopic', group: undefined, area: true },
      { id: 'questions.import', group: undefined, area: true },
      { id: 'questions.generate', group: undefined, area: true },
    ])
  })
})

describe('Questões’ commands', () => {
  const went: Place[] = []
  const undo = installNavigation({
    href: () => '#/',
    go: (place) => {
      went.push(place)
    },
    focused: () => null,
  })
  afterEach(() => {
    went.length = 0
    closeDialog()
  })
  afterAll(() => {
    undo()
  })

  function run(id: string, here: QuestionsLocation | null = null): void {
    const command = questionsModule.commands?.find((candidate) => candidate.id === id)
    if (command === undefined) throw new Error(`no command ${id}`)
    void command.run({ here: () => here })
  }

  it('go to the bank', () => {
    run('nav.questions')
    expect(went).toEqual([{ name: 'module', module: 'questions' }])
    expect(currentDialog()).toBeNull()
  })

  it('open each dialog, without a topic away from Questões', () => {
    run('questions.new')
    expect(currentDialog()).toEqual({ kind: 'question' })
    run('questions.newTopic')
    expect(currentDialog()).toEqual({ kind: 'topic' })
    run('questions.import')
    expect(currentDialog()).toEqual({ kind: 'paste', mode: 'paste' })
    run('questions.generate')
    expect(currentDialog()).toEqual({ kind: 'paste', mode: 'generate' })
    expect(went).toEqual([])
  })

  it('take the topic on screen into the dialog only when it is a file of questions/', () => {
    const own: QuestionsLocation = { topic: 'questions/Redes.md' }
    run('questions.new', own)
    expect(currentDialog()).toEqual({ kind: 'question', topic: 'questions/Redes.md' })
    run('questions.import', own)
    expect(currentDialog()).toEqual({ kind: 'paste', mode: 'paste', topic: 'questions/Redes.md' })
    run('questions.generate', own)
    expect(currentDialog()).toEqual({
      kind: 'paste',
      mode: 'generate',
      topic: 'questions/Redes.md',
    })
    run('questions.newTopic', own)
    expect(currentDialog()).toEqual({ kind: 'topic' })

    // A lesson's questions are written in the lesson, never from here.
    const lesson: QuestionsLocation = { topic: 'courses/Go/m1/aula.md' }
    run('questions.new', lesson)
    expect(currentDialog()).toEqual({ kind: 'question' })
    run('questions.new', BANK)
    expect(currentDialog()).toEqual({ kind: 'question' })
  })
})
