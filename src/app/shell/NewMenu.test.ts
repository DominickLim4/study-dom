import { BookMarked, FlaskConical, Newspaper } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineModule, type AnyModule } from '@/kernel'
import { APP_MODULES, startModules } from '@/app/modules'
import { probeModule } from '@/app/testing/probe-module'
import { newMenuGroups } from './NewMenu'

// "Novo": the app's own items and those the modules declare (`create`), in one list of sections.

let stop: () => void = () => undefined
beforeEach(() => {
  stop = startModules()
})
afterEach(() => {
  stop()
})

function withModules(...more: AnyModule[]): void {
  stop()
  stop = startModules([...APP_MODULES, ...more])
}

const shown = () =>
  newMenuGroups().map((section) => section.map((item) => [item.command, item.label]))

describe('the items of "Novo"', () => {
  it('are today’s, section by section, Leitura between Tarefa and Desenho', () => {
    expect(shown()).toEqual([
      [
        ['notes.new', 'Nota'],
        ['notes.daily', 'Nota de hoje'],
        ['tasks.capture', 'Tarefa'],
        ['readings.new', 'Leitura'],
        ['drawings.new', 'Desenho'],
      ],
      [
        ['problems.new', 'Problema'],
        ['questions.new', 'Questão'],
        ['questions.newTopic', 'Tema de questões'],
        ['courses.new', 'Curso'],
        ['tracks.new', 'Roadmap'],
        ['decks.new', 'Pacote de flashcards'],
        ['courses.import', 'Importar curso ou problema…'],
      ],
      [['blog.newPost', 'Post do blog']],
    ])
  })

  it('keep "Post do blog" alone in the last section, with the blog’s icon', () => {
    expect(newMenuGroups()[2]).toEqual([
      { command: 'blog.newPost', label: 'Post do blog', icon: Newspaper },
    ])
  })

  it('show a module’s item with the module’s icon unless it declares its own', () => {
    const reading = newMenuGroups()[0]?.find((item) => item.command === 'readings.new')
    expect(reading?.icon).toBe(BookMarked)
  })

  it('put an installed module’s item in the section and at the place it declares', () => {
    withModules(probeModule)

    expect(shown()[2]).toEqual([
      ['blog.newPost', 'Post do blog'],
      ['sonda.new', 'Sonda'],
    ])
    expect(newMenuGroups()[2]?.[1]?.icon).toBe(FlaskConical)
    // The other sections are as before.
    expect(shown()[0]?.map(([command]) => command)).toEqual([
      'notes.new',
      'notes.daily',
      'tasks.capture',
      'readings.new',
      'drawings.new',
    ])
  })

  it('give a tie in order to the app’s item first, and take an icon of the item’s own', () => {
    const early = defineModule<null>({
      id: 'cedo',
      label: 'Cedo',
      commands: [{ id: 'cedo.new', title: 'Novo cedo', run: () => undefined }],
      create: [{ command: 'cedo.new', label: 'Cedo', section: 1, order: 40, icon: FlaskConical }],
    })
    withModules(early)

    const at = shown()[1]?.findIndex(([command]) => command === 'courses.new') ?? -1
    expect(shown()[1]?.slice(at, at + 2)).toEqual([
      ['courses.new', 'Curso'],
      ['cedo.new', 'Cedo'],
    ])
    expect(newMenuGroups()[1]?.[at + 1]?.icon).toBe(FlaskConical)
  })
})
