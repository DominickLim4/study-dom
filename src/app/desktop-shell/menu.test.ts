import { describe, expect, it } from 'vitest'
import type { ShellMenuCommand } from '@/platform/types'
import { quitAnswer, runMenuCommand } from './menu'

function bridge(keyboard: { id: string; msAgo: number } | null = null) {
  const ran: string[] = []
  let checked = 0
  const deps = {
    run: (id: string) => {
      ran.push(id)
      return true
    },
    ranFromKeyboardWithin: (id: string, ms: number) =>
      keyboard !== null && keyboard.id === id && keyboard.msAgo <= ms,
    checkForUpdate: () => {
      checked++
    },
  }
  return { deps, ran, checked: () => checked }
}

describe('the menu bar of the system', () => {
  it.each([
    ['settings', 'nav.settings'],
    ['new-note', 'notes.new'],
    ['palette', 'palette.toggle'],
    ['shortcuts', 'help.shortcuts'],
  ] as [ShellMenuCommand, string][])('runs %s as the command %s', (command, id) => {
    const { deps, ran } = bridge()
    runMenuCommand(command, deps)
    expect(ran).toEqual([id])
  })

  it('looks for an update', () => {
    const { deps, ran, checked } = bridge()
    runMenuCommand('check-update', deps)
    expect(ran).toEqual([])
    expect(checked()).toBe(1)
  })

  it('never runs a command twice for one key press the page already took', () => {
    // ⌘K reached the page's own shortcut and, in the same press, the menu item with ⌘K.
    const same = bridge({ id: 'palette.toggle', msAgo: 40 })
    runMenuCommand('palette', same.deps)
    expect(same.ran).toEqual([])

    // A click on the menu item a while after using the shortcut runs it.
    const later = bridge({ id: 'palette.toggle', msAgo: 2_000 })
    runMenuCommand('palette', later.deps)
    expect(later.ran).toEqual(['palette.toggle'])

    const other = bridge({ id: 'nav.settings', msAgo: 10 })
    runMenuCommand('palette', other.deps)
    expect(other.ran).toEqual(['palette.toggle'])
  })
})

describe('answering a request to quit', () => {
  it('quits once everything is saved', async () => {
    const blocked: unknown[] = []
    const answer = quitAnswer({
      flush: () => Promise.resolve(true),
      onBlocked: () => blocked.push(1),
    })
    expect(await answer()).toBe(true)
    expect(blocked).toEqual([])
  })

  it('stays open and says so when something could not be saved', async () => {
    const blocked: unknown[] = []
    const answer = quitAnswer({
      flush: () => Promise.resolve(false),
      onBlocked: () => blocked.push(1),
    })
    expect(await answer()).toBe(false)
    expect(blocked).toHaveLength(1)
  })

  it('stays open when saving fails outright', async () => {
    const blocked: unknown[] = []
    const answer = quitAnswer({
      flush: () => Promise.reject(new Error('disk')),
      onBlocked: () => blocked.push(1),
    })
    expect(await answer()).toBe(false)
    expect(blocked).toHaveLength(1)
  })
})
