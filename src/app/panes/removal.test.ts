import { describe, expect, it } from 'vitest'
import type { Route } from '@/app/router'
import { initialLayout, openBeside, type PaneLayout } from './layout'
import { afterRemoval } from './removal'

function layoutOf(...routes: Route[]): PaneLayout {
  const [first, ...rest] = routes
  if (first === undefined) throw new Error('a layout has a pane')
  let layout = initialLayout(first)
  for (const route of rest) layout = openBeside(layout, route)
  return layout
}

const routes = (layout: PaneLayout) => layout.panes.map((pane) => pane.route)

describe('panes after something went to the trash', () => {
  it('sends every pane on the course, a lesson of it, read or written, back to the courses', () => {
    const layout = layoutOf(
      { name: 'course', dir: 'courses/Grafos' },
      { name: 'course', dir: 'courses/grafos', lesson: '01', write: true },
      { name: 'course', dir: 'courses/Grafos 2' },
      { name: 'notes', resume: false },
    )

    expect(routes(afterRemoval(layout, 'courses/Grafos'))).toEqual([
      { name: 'courses' },
      { name: 'courses' },
      { name: 'course', dir: 'courses/Grafos 2' },
      { name: 'notes', resume: false },
    ])
  })

  it('sends a file shown without a tab back to the notes, and leaves the rest', () => {
    const layout = layoutOf({ name: 'file', path: 'courses/Grafos/assets/a.png' }, { name: 'home' })
    expect(routes(afterRemoval(layout, 'courses/Grafos'))).toEqual([
      { name: 'notes', resume: false },
      { name: 'home' },
    ])
    expect(afterRemoval(layout, 'outra')).toBe(layout)
  })
})
