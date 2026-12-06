import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { MenuBar, type MenuBarEntry, type MenuBarMenu } from './MenuBar'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

const loading: readonly MenuBarEntry[] = [
  { kind: 'item', id: 'loading', label: 'Lendo…', disabled: true },
]

const courses: readonly MenuBarEntry[] = [
  {
    kind: 'item',
    id: 'grafos',
    label: 'Grafos',
    children: () => [{ kind: 'item', id: 'intro', label: 'Introdução' }],
  },
]

function menus(entries: readonly MenuBarEntry[]): MenuBarMenu[] {
  return [
    { id: 'courses', label: 'Cursos', onActivate: () => undefined, entries: () => entries },
    {
      id: 'tracks',
      label: 'Trilhas',
      onActivate: () => undefined,
      entries: () => [{ kind: 'item', id: 'none', label: 'Nenhuma trilha', disabled: true }],
    },
  ]
}

/**
 * What a browser sends when the screen changes under a pointer that did not move (a menu closing,
 * an element growing): it entered the top item, with no move over it.
 */
function enteredAtRest(element: Element) {
  const box = element.getBoundingClientRect()
  element.dispatchEvent(
    new PointerEvent('pointerover', {
      bubbles: true,
      pointerType: 'mouse',
      clientX: box.x + box.width / 2,
      clientY: box.y + box.height / 2,
    }),
  )
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 400))

describe('a pointer at rest over the bar', () => {
  it('opens nothing, and leaves the menu the keyboard opened where it is', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<MenuBar label="Áreas" menus={menus(courses)} />)
      await Promise.resolve()
    })
    const bar = page.getByRole('menubar')
    const cursos = bar.getByRole('menuitem', { name: 'Cursos' }).element()
    const trilhas = bar.getByRole('menuitem', { name: 'Trilhas' }).element()

    enteredAtRest(cursos)
    await settle()
    expect(document.querySelector('[role="menu"]')).toBeNull()

    ;(cursos as HTMLElement).focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(page.getByRole('menuitem', { name: 'Grafos' })).toHaveFocus()
    enteredAtRest(trilhas)
    await settle()
    await expect.element(page.getByRole('menuitem', { name: 'Grafos' })).toHaveFocus()
    expect(page.getByRole('menuitem', { name: 'Nenhuma trilha' }).query()).toBeNull()
  })

  it('opens the menu of a top item the pointer moves onto', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<MenuBar label="Áreas" menus={menus(courses)} />)
      await Promise.resolve()
    })
    await userEvent.hover(page.getByRole('menubar').getByRole('menuitem', { name: 'Trilhas' }))
    await expect.element(page.getByRole('menuitem', { name: 'Nenhuma trilha' })).toBeVisible()
  })
})

describe('a menu opened from the keyboard before its entries are read', () => {
  it('moves the keyboard to the first entry when they arrive, so Right opens its submenu', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const render = (entries: readonly MenuBarEntry[]) => {
      root?.render(<MenuBar label="Áreas" menus={menus(entries)} />)
    }
    await act(async () => {
      render(loading)
      await Promise.resolve()
    })

    page.getByRole('menubar').getByRole('menuitem', { name: 'Cursos' }).element().focus()
    await userEvent.keyboard('{ArrowDown}')
    const menu = page.getByRole('menu')
    await expect.element(menu).toHaveFocus()

    await act(async () => {
      render(courses)
      await Promise.resolve()
    })
    await expect.element(page.getByRole('menuitem', { name: 'Grafos' })).toHaveFocus()

    await userEvent.keyboard('{ArrowRight}')
    await expect.element(page.getByRole('menuitem', { name: 'Introdução' })).toHaveFocus()
    expect(document.querySelectorAll('[role="menu"]')).toHaveLength(2)
  })
})
