import { afterEach, describe, expect, it } from 'vitest'
import { installNoteLineFocus, showPlace } from './note-line'

// A note asked for at a line: the notes put the caret there before it shows; without them (not
// installed, or their code cannot be loaded) the note shows anyway.

let undo: () => void = () => undefined
afterEach(() => {
  undo()
})

describe('showing a place', () => {
  it('asks the notes for the caret on the line first, then shows the note', async () => {
    const asked: [string, number][] = []
    const order: string[] = []
    undo = installNoteLineFocus((path, line) => {
      asked.push([path, line])
      order.push('focus')
      return Promise.resolve()
    })
    await new Promise<void>((done) => {
      showPlace({ name: 'note', path: 'notes/a.md', line: 3 }, () => {
        order.push('show')
        done()
      })
    })
    expect(asked).toEqual([['notes/a.md', 3]])
    expect(order).toEqual(['focus', 'show'])
  })

  it('shows the note when the notes cannot be loaded', async () => {
    undo = installNoteLineFocus(() => Promise.reject(new Error('offline')))
    await new Promise<void>((done) => {
      showPlace({ name: 'note', path: 'notes/a.md', line: 0 }, done)
    })
  })

  it('shows at once a note without a line, any other place, or without the notes', () => {
    const shown: string[] = []
    showPlace({ name: 'note', path: 'notes/a.md', line: 2 }, () => shown.push('no notes'))
    undo = installNoteLineFocus(() => {
      throw new Error('not asked')
    })
    showPlace({ name: 'note', path: 'notes/a.md' }, () => shown.push('no line'))
    showPlace({ name: 'home' }, () => shown.push('home'))
    expect(shown).toEqual(['no notes', 'no line', 'home'])
  })

  it('uses the latest focus installed, and the one before once it is undone', async () => {
    const used: string[] = []
    const first = installNoteLineFocus(() => {
      used.push('first')
      return Promise.resolve()
    })
    const second = installNoteLineFocus(() => {
      used.push('second')
      return Promise.resolve()
    })
    const show = () =>
      new Promise<void>((done) => {
        showPlace({ name: 'note', path: 'notes/a.md', line: 1 }, done)
      })
    await show()
    second()
    await show()
    first()
    expect(used).toEqual(['second', 'first'])
  })
})
