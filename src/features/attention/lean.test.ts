import { describe, expect, it } from 'vitest'
import { adoptBacklinks, enterLean, leaveLean, parseLeanMemory, type LeanLayout } from './lean'

const open: LeanLayout = {
  sidebarCollapsed: false,
  backlinksOpen: true,
  maximized: null,
  menuBarShown: true,
}
const twoPanes = { focused: 'p2', panes: 2 }
const after = { focused: 'p2', paneIds: ['p1', 'p2'] }

describe('Tela enxuta', () => {
  it('collapses the sidebar, closes the backlinks, maximizes the focused pane, hides the menu bar', () => {
    const memory = enterLean(open, twoPanes)
    expect(memory.before).toEqual(open)
    expect(memory.applied).toEqual({
      sidebarCollapsed: true,
      backlinksOpen: false,
      maximized: 'p2',
      menuBarShown: false,
    })
    // One pane is never maximized: left as it was.
    expect(enterLean(open, { focused: 'p1', panes: 1 }).applied.maximized).toBeNull()
  })

  it('puts back exactly what it changed when turned off (T1)', () => {
    const memory = enterLean(open, twoPanes)
    expect(leaveLean(memory, memory.applied, after)).toEqual(open)
  })

  it('keeps a change the person made while it was on', () => {
    const memory = enterLean(open, twoPanes)
    // The sidebar shown again and the maximized pane restored by hand, during the mode.
    const changed = { ...memory.applied, sidebarCollapsed: false, maximized: null }
    expect(leaveLean(memory, changed, after)).toEqual({ ...open, sidebarCollapsed: false })
    // Before the mode the sidebar was collapsed; the person showed it: it stays shown.
    const collapsedBefore = enterLean({ ...open, sidebarCollapsed: true }, twoPanes)
    expect(
      leaveLean(collapsedBefore, { ...collapsedBefore.applied, sidebarCollapsed: false }, after)
        .sidebarCollapsed,
    ).toBe(false)
  })

  it('does not bring back a maximized pane that is gone or no longer focused', () => {
    const memory = enterLean({ ...open, maximized: 'p1' }, { focused: 'p1', panes: 2 })
    expect(memory.applied.maximized).toBe('p1')
    expect(leaveLean(memory, memory.applied, { focused: 'p1', paneIds: ['p1'] }).maximized).toBe(
      'p1',
    )
    expect(leaveLean(memory, memory.applied, { focused: 'p2', paneIds: ['p2'] }).maximized).toBe(
      null,
    )
  })

  it('takes in the backlinks panel when the notes area loads during the mode', () => {
    let memory = enterLean({ ...open, backlinksOpen: null }, twoPanes)
    expect(memory.applied.backlinksOpen).toBeNull()
    memory = adoptBacklinks(memory, true)
    expect(memory.before.backlinksOpen).toBe(true)
    expect(memory.applied.backlinksOpen).toBe(false)
    expect(adoptBacklinks(memory, false)).toBe(memory)
    expect(leaveLean(memory, memory.applied, after).backlinksOpen).toBe(true)
    // Not loaded at the end: nothing to put back there.
    expect(leaveLean(memory, { ...memory.applied, backlinksOpen: null }, after).backlinksOpen).toBe(
      null,
    )
    // Never seen during the mode: left as it is.
    const unseen = enterLean({ ...open, backlinksOpen: null }, twoPanes)
    expect(
      leaveLean(unseen, { ...unseen.applied, backlinksOpen: false }, after).backlinksOpen,
    ).toBe(false)
  })

  it('reads back only a memory it wrote', () => {
    const memory = enterLean(open, twoPanes)
    expect(parseLeanMemory(JSON.parse(JSON.stringify(memory)))).toEqual(memory)
    expect(parseLeanMemory(null)).toBeNull()
    expect(parseLeanMemory({ before: open })).toBeNull()
    expect(parseLeanMemory({ before: { ...open, maximized: 3 }, applied: open })).toBeNull()
  })
})
