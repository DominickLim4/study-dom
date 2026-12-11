import { describe, expect, it, onTestFinished } from 'vitest'
import { startModules } from '@/app/modules'
import type { Route } from '@/app/router'
import {
  MAX_PANES,
  arrangement,
  capacityFor,
  closePane,
  companionOf,
  companionShown,
  focusPane,
  initialLayout,
  movePane,
  navigate,
  neighbor,
  openBeside,
  openCompanion,
  parseLayout,
  replaceGone,
  resize,
  serializeLayout,
  setRoute,
  swapCompanion,
  toggleMaximize,
  visiblePanes,
  type PaneLayout,
} from './layout'

const home: Route = { name: 'home' }
const review: Route = { name: 'review', start: false }
const note = (path: string): Route => ({ name: 'note', path })

/** One pane per route, opened beside each other in order; the last one is focused. */
function layoutOf(...routes: Route[]): PaneLayout {
  const [first, ...rest] = routes
  let layout = initialLayout(first ?? home)
  for (const route of rest) layout = openBeside(layout, route)
  return layout
}

const ids = (layout: PaneLayout, capacity = MAX_PANES) =>
  visiblePanes(layout, capacity).map((pane) => pane.id)

describe('arrangement and room', () => {
  it('arranges 1, 2, 3 and 4 visible panes', () => {
    expect([1, 2, 3, 4].map(arrangement)).toEqual(['one', 'two', 'three', 'four'])
  })

  it('fits 1 pane on a phone, 2 below 1100px and 4 from there', () => {
    expect(capacityFor(390)).toBe(1)
    expect(capacityFor(640)).toBe(1)
    expect(capacityFor(641)).toBe(2)
    expect(capacityFor(1099)).toBe(2)
    expect(capacityFor(1100)).toBe(4)
    expect(capacityFor(1440)).toBe(4)
  })
})

describe('opening, navigating and closing', () => {
  it('starts with one focused pane on the route it is given', () => {
    const layout = initialLayout(review)
    expect(layout.panes).toEqual([{ id: 'p1', route: review }])
    expect(layout.focused).toBe('p1')
  })

  it('opens beside the focused pane, focuses the new one, and navigates only the focused one', () => {
    let layout = layoutOf(note('a.md'), review)
    expect(layout.panes.map((pane) => pane.id)).toEqual(['p1', 'p2'])
    expect(layout.focused).toBe('p2')
    layout = focusPane(layout, 'p1')
    layout = openBeside(layout, home)
    expect(layout.panes.map((pane) => pane.id)).toEqual(['p1', 'p3', 'p2'])
    layout = navigate(layout, note('b.md'))
    expect(layout.panes.map((pane) => pane.route)).toEqual([note('a.md'), note('b.md'), review])
  })

  it('reuses the least recently focused pane when four are open', () => {
    let layout = layoutOf(note('a.md'), note('b.md'), note('c.md'), note('d.md'))
    layout = focusPane(layout, 'p1')
    layout = focusPane(layout, 'p3')
    // Recency now: p3, p1, p4, p2: p2 was focused longest ago.
    layout = openBeside(layout, review)
    expect(layout.panes).toHaveLength(4)
    expect(layout.focused).toBe('p2')
    expect(layout.panes.find((pane) => pane.id === 'p2')?.route).toEqual(review)
  })

  it('closes a pane and focuses the one focused before it; the last pane stays', () => {
    let layout = layoutOf(note('a.md'), note('b.md'), review)
    layout = focusPane(layout, 'p1')
    layout = focusPane(layout, 'p3')
    layout = closePane(layout, 'p3')
    expect(layout.panes.map((pane) => pane.id)).toEqual(['p1', 'p2'])
    expect(layout.focused).toBe('p1')
    layout = closePane(closePane(layout, 'p2'), 'p1')
    expect(layout.panes.map((pane) => pane.id)).toEqual(['p1'])
    expect(closePane(layout, 'nope')).toBe(layout)
  })

  it('closing an unfocused pane keeps the focus, and ids are reused', () => {
    let layout = layoutOf(home, review, note('a.md'))
    layout = closePane(layout, 'p1')
    expect(layout.focused).toBe('p3')
    layout = openBeside(layout, home)
    expect(layout.panes.map((pane) => pane.id)).toEqual(['p2', 'p3', 'p1'])
  })

  it('changes the route of a pane that is not focused, and ignores what does not change', () => {
    const layout = layoutOf(home, review)
    const next = setRoute(layout, 'p1', note('a.md'))
    expect(next.panes[0]?.route).toEqual(note('a.md'))
    expect(next.focused).toBe('p2')
    expect(setRoute(next, 'p1', note('a.md'))).toBe(next)
    expect(setRoute(next, 'p9', home)).toBe(next)
  })
})

describe('focus and moving by direction', () => {
  it('finds neighbours in two, three and four panes', () => {
    const two = layoutOf(home, review)
    expect(neighbor(two, 'p1', 'right', 4)).toBe('p2')
    expect(neighbor(two, 'p2', 'left', 4)).toBe('p1')
    expect(neighbor(two, 'p1', 'up', 4)).toBeNull()

    // Three: p1 large on the left, p2 above p3 on the right.
    let three = layoutOf(home, review, note('a.md'))
    expect(neighbor(three, 'p2', 'down', 4)).toBe('p3')
    expect(neighbor(three, 'p3', 'up', 4)).toBe('p2')
    expect(neighbor(three, 'p3', 'left', 4)).toBe('p1')
    // From the large pane, right goes to the more recently focused of the two.
    expect(neighbor(three, 'p1', 'right', 4)).toBe('p3')
    three = focusPane(three, 'p2')
    expect(neighbor(three, 'p1', 'right', 4)).toBe('p2')

    // Four: a 2×2 grid in reading order.
    const four = layoutOf(home, review, note('a.md'), note('b.md'))
    expect(neighbor(four, 'p1', 'down', 4)).toBe('p3')
    expect(neighbor(four, 'p4', 'left', 4)).toBe('p3')
    expect(neighbor(four, 'p4', 'up', 4)).toBe('p2')
    expect(neighbor(four, 'p9', 'up', 4)).toBeNull()
  })

  it('focuses by direction, and next goes through every pane, kept ones included', () => {
    let layout = layoutOf(home, review, note('a.md'))
    layout = focusPane(layout, 'left')
    expect(layout.focused).toBe('p1')
    expect(focusPane(layout, 'up')).toBe(layout)
    expect(focusPane(layout, 'p9')).toBe(layout)
    // On a phone only the focused pane shows; next still reaches the others.
    layout = focusPane(layout, 'next', 1)
    expect(layout.focused).toBe('p2')
    expect(ids(layout, 1)).toEqual(['p2'])
    layout = focusPane(focusPane(layout, 'next', 1), 'next', 1)
    expect(layout.focused).toBe('p1')
  })

  it('moves a pane by swapping it with its neighbour', () => {
    let layout = layoutOf(home, review, note('a.md'))
    layout = movePane(layout, 'p3', 'left')
    expect(layout.panes.map((pane) => pane.id)).toEqual(['p3', 'p2', 'p1'])
    layout = movePane(layout, 'p3', 'next')
    expect(layout.panes.map((pane) => pane.id)).toEqual(['p2', 'p3', 'p1'])
    expect(movePane(layout, 'p2', 'up')).toBe(layout)
    expect(movePane(initialLayout(home), 'p1', 'next')).toEqual(initialLayout(home))
  })
})

describe('maximizing', () => {
  it('shows the maximized pane alone, keeps the others, and restores them', () => {
    let layout = layoutOf(home, review, note('a.md'))
    layout = toggleMaximize(layout, 'p2')
    expect(layout.focused).toBe('p2')
    expect(ids(layout)).toEqual(['p2'])
    expect(layout.panes).toHaveLength(3)
    layout = toggleMaximize(layout, 'p2')
    expect(ids(layout)).toEqual(['p1', 'p2', 'p3'])
    expect(toggleMaximize(initialLayout(home), 'p1').maximized).toBeNull()
    expect(toggleMaximize(layout, 'p9')).toBe(layout)
  })

  it('ends the maximization when another pane takes the focus, so the focus is always seen', () => {
    let layout = toggleMaximize(layoutOf(home, review), 'p1')
    layout = focusPane(layout, 'p2')
    expect(layout.maximized).toBeNull()
    expect(ids(layout)).toContain('p2')
  })

  it('closing the maximized pane restores the arrangement', () => {
    const layout = closePane(toggleMaximize(layoutOf(home, review, home), 'p2'), 'p2')
    expect(layout.maximized).toBeNull()
    expect(ids(layout)).toEqual(['p1', 'p3'])
  })
})

describe('narrow windows (P4)', () => {
  it('shows the focused pane and the most recent others, keeping the rest', () => {
    let layout = layoutOf(home, review, note('a.md'), note('b.md'))
    layout = focusPane(layout, 'p1')
    expect(ids(layout, 2)).toEqual(['p1', 'p4'])
    expect(ids(layout, 1)).toEqual(['p1'])
    expect(layout.panes).toHaveLength(4)
    // Widening brings every kept pane back, in arrangement order.
    expect(ids(layout, 4)).toEqual(['p1', 'p2', 'p3', 'p4'])
  })

  it('always shows the focused pane, whichever was hidden', () => {
    let layout = layoutOf(home, review, note('a.md'), note('b.md'))
    for (const id of ['p2', 'p3', 'p1', 'p4']) {
      layout = focusPane(layout, id)
      for (const capacity of [1, 2, 4]) expect(ids(layout, capacity)).toContain(id)
    }
  })

  it('directions only reach panes that are shown', () => {
    const layout = focusPane(layoutOf(home, review, note('a.md'), note('b.md')), 'p1')
    expect(neighbor(layout, 'p1', 'right', 2)).toBe('p4')
    expect(neighbor(layout, 'p1', 'down', 2)).toBeNull()
    expect(focusPane(layout, 'right', 1)).toBe(layout)
  })
})

describe('divider sizes', () => {
  it('remembers sizes per group, and forgets them on reset or when invalid', () => {
    let layout = resize(initialLayout(home), '2', [30, 70])
    expect(layout.sizes).toEqual({ '2': [30, 70] })
    layout = resize(layout, '4/left', [55, 45])
    expect(resize(layout, '2', [30, Number.NaN]).sizes).toEqual({ '4/left': [55, 45] })
    expect(resize(layout, '2', null).sizes).toEqual({ '4/left': [55, 45] })
    expect(resize(layout, 'wide', [50, 50]).sizes).toEqual(layout.sizes)
    const none = initialLayout(home)
    expect(resize(none, '3', null)).toBe(none)
  })
})

describe('stored layout (P3)', () => {
  it('reads back what it stored', () => {
    let layout = layoutOf(note('notes/Grafos.md'), { name: 'courses' }, home)
    layout = resize(toggleMaximize(layout, 'p2'), '3', [60, 40])
    const stored: unknown = JSON.parse(JSON.stringify(serializeLayout(layout)))
    expect(parseLayout(stored)).toEqual(layout)
  })

  it('refuses a layout of another version or shape', () => {
    const good = serializeLayout(layoutOf(home, review))
    const broken: unknown[] = [
      undefined,
      null,
      'p1',
      [],
      { ...good, version: 2 },
      { ...good, version: undefined },
      { ...good, panes: [] },
      { ...good, panes: 'p1' },
      { ...good, panes: [...good.panes, ...good.panes, ...good.panes] },
      { ...good, panes: [good.panes[0], good.panes[0]] },
      { ...good, panes: [{ id: 'p1' }] },
      { ...good, panes: [{ id: '../x', route: '#/' }] },
      { ...good, panes: [{ id: 'p1', route: 'javascript:alert(1)' }] },
      { ...good, panes: [{ id: 'p1', route: `#/${'a'.repeat(5000)}` }] },
      { ...good, panes: [null] },
      { ...good, focused: 'p7' },
      { ...good, focused: 3 },
    ]
    for (const value of broken) expect(parseLayout(value)).toBeNull()
  })

  it('drops the parts that do not fit instead of refusing the layout', () => {
    const good = serializeLayout(layoutOf(home, review))
    const layout = parseLayout({
      ...good,
      maximized: 'p9',
      sizes: { '2': [10, 20], '3': [50, 50], nope: [50, 50], '4': 'x' },
      recent: ['p9', 7, 'p1'],
    })
    expect(layout?.maximized).toBeNull()
    expect(layout?.sizes).toEqual({ '3': [50, 50] })
    expect(layout?.recent).toEqual(['p2', 'p1'])
    expect(parseLayout({ ...good, sizes: null })?.sizes).toEqual({})
  })

  it('keeps the address of a reading pane through a store and a read', () => {
    // Leituras is a module: the address is read by the app's modules, as the app starts.
    const stop = startModules()
    onTestFinished(stop)
    const address = '#/leituras/reading/A%20b.md'
    const layout = parseLayout({
      version: 1,
      panes: [{ id: 'p1', route: address }],
      focused: 'p1',
      maximized: null,
    })
    expect(layout).not.toBeNull()
    if (layout === null) return
    const stored = serializeLayout(layout)
    expect(stored.panes).toEqual([{ id: 'p1', route: address }])
    const again = parseLayout(JSON.parse(JSON.stringify(stored)))
    expect(again === null ? null : serializeLayout(again).panes).toEqual([
      { id: 'p1', route: address },
    ])
  })

  it('reads an unknown address as Início, as the address bar does', () => {
    const layout = parseLayout({
      version: 1,
      panes: [{ id: 'p1', route: '#/nao-existe' }],
      focused: 'p1',
      maximized: 'p1',
    })
    expect(layout?.panes).toEqual([{ id: 'p1', route: home }])
    // One pane is never maximized.
    expect(layout?.maximized).toBeNull()
  })

  it('shows the recent notes in panes whose note is gone', () => {
    const layout = layoutOf(note('notes/fica.md'), note('notes/sumiu.md'), review)
    const next = replaceGone(
      layout,
      (route) => route.name === 'note' && route.path === 'notes/sumiu.md',
    )
    expect(next.panes.map((pane) => pane.route)).toEqual([
      note('notes/fica.md'),
      { name: 'notes', resume: false },
      review,
    ])
    expect(replaceGone(layout, () => false)).toBe(layout)
  })
})

describe('notes beside a course', () => {
  const course: Route = { name: 'course', dir: 'courses/grafos', lesson: '01-introducao' }
  const notes: Route = { name: 'notes', resume: true }

  it('opens the notes on the side asked, focused, and knows them as the course’s companion', () => {
    const right = openCompanion(initialLayout(course), 'p1', 'right', notes)
    expect(right.panes.map((pane) => pane.route.name)).toEqual(['course', 'notes'])
    expect(right.focused).toBe(right.panes[1]?.id)
    expect(companionOf(right)).toMatchObject({ notesSide: 'right', course: { id: 'p1' } })

    const left = openCompanion(initialLayout(course), 'p1', 'left', notes)
    expect(left.panes.map((pane) => pane.route.name)).toEqual(['notes', 'course'])
    expect(companionOf(left)).toMatchObject({ notesSide: 'left', course: { id: 'p1' } })
  })

  it('is a companion only with exactly a course and a pane of the notes area', () => {
    expect(companionOf(initialLayout(course))).toBeNull()
    expect(companionOf(layoutOf(course, home))).toBeNull()
    expect(companionOf(layoutOf(course, note('a.md'), note('b.md')))).toBeNull()
    expect(companionOf(layoutOf(note('a.md'), course))).toMatchObject({ notesSide: 'left' })
    expect(companionOf(layoutOf(course, { name: 'trash' }))).toMatchObject({ notesSide: 'right' })
    expect(companionOf(layoutOf(course, { name: 'drawing', path: 'x.excalidraw' }))).not.toBeNull()
  })

  it('swaps the sides and keeps the focus where it was', () => {
    const opened = openCompanion(initialLayout(course), 'p1', 'right', notes)
    const swapped = swapCompanion(opened)
    expect(swapped.panes.map((pane) => pane.route.name)).toEqual(['notes', 'course'])
    expect(swapped.focused).toBe(opened.focused)
    expect(companionOf(swapped)?.notesSide).toBe('left')
    expect(swapCompanion(initialLayout(course))).toEqual(initialLayout(course))
  })

  it('does not stack a second companion, and leaves other arrangements alone', () => {
    const opened = openCompanion(initialLayout(course), 'p1', 'right', notes)
    expect(openCompanion(opened, 'p1', 'left', notes).panes).toEqual(opened.panes)
    const busy = layoutOf(course, home)
    expect(openCompanion(busy, busy.panes[0]?.id ?? '', 'right', notes)).toBe(busy)
  })

  it('is shown only with room for two panes and nothing maximized', () => {
    const opened = openCompanion(initialLayout(course), 'p1', 'right', notes)
    expect(companionShown(opened, 4)).toBe(true)
    expect(companionShown(opened, 2)).toBe(true)
    expect(companionShown(opened, 1)).toBe(false)
    expect(companionShown(toggleMaximize(opened, 'p1'), 4)).toBe(false)
    expect(companionShown(initialLayout(course), 4)).toBe(false)
  })
})
