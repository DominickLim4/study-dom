import { afterEach, describe, expect, it } from 'vitest'
import { askTrashCourse, importPackage, newCourse, provideRequests } from './requests'

// "Novo curso", "Importar curso ou problema" and "Mover curso para a lixeira…", asked for from
// anywhere and done by the provider mounted while a vault is open.

function provider() {
  const asked: unknown[] = []
  const undo = provideRequests({
    newCourse: () => asked.push('new'),
    importPackage: () => asked.push('import'),
    askTrash: (dir, opener) => asked.push(['trash', dir, opener]),
  })
  return { asked, undo }
}

let undos: (() => void)[] = []
afterEach(() => {
  for (const undo of undos) undo()
  undos = []
})

describe('what is asked of Cursos', () => {
  it('reaches the provider mounted now', () => {
    const { asked, undo } = provider()
    undos.push(undo)
    newCourse()
    importPackage()
    askTrashCourse('courses/py')
    expect(asked).toEqual(['new', 'import', ['trash', 'courses/py', null]])
  })

  it('carries what asked for the trash, for the keyboard to land on afterwards', () => {
    const { asked, undo } = provider()
    undos.push(undo)
    const opener = {} as Element
    askTrashCourse('courses/py', opener)
    expect(asked).toEqual([['trash', 'courses/py', opener]])
  })

  it('does nothing without a provider, and nothing once the provider is gone', () => {
    expect(() => {
      newCourse()
      importPackage()
      askTrashCourse('courses/py')
    }).not.toThrow()
    const { asked, undo } = provider()
    undo()
    newCourse()
    importPackage()
    askTrashCourse('courses/py')
    expect(asked).toEqual([])
  })

  it('goes to the latest provider; an earlier one gone does not take it away', () => {
    const first = provider()
    const second = provider()
    undos.push(second.undo)
    first.undo()
    newCourse()
    expect(first.asked).toEqual([])
    expect(second.asked).toEqual(['new'])
  })
})
