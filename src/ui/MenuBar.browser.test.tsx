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
      root?.render(<MenuBar label="Áreas" menus={menus(courses)} more={{ label: 'Mais' }} />)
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
      root?.render(<MenuBar label="Áreas" menus={menus(courses)} more={{ label: 'Mais' }} />)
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
      root?.render(<MenuBar label="Áreas" menus={menus(entries)} more={{ label: 'Mais' }} />)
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

describe('a bar narrower than its items', () => {
  const names = ['Início', 'Tarefas', 'Revisão', 'Notas', 'Cursos', 'Roadmaps', 'Blog']
  const icon = <svg aria-hidden="true" viewBox="0 0 16 16" />
  const many: MenuBarMenu[] = [
    ...names.map((name, index): MenuBarMenu => ({
      id: name,
      label: name,
      icon,
      current: index === names.length - 1,
      onActivate: () => undefined,
      entries: () => [{ kind: 'item', id: `${name}-a`, label: `Dentro de ${name}` }],
    })),
    {
      id: 'settings',
      label: 'Configurações',
      icon,
      end: true,
      onActivate: () => undefined,
      entries: () => [],
    },
  ]

  /** Every top item drawn, as boxes, and whether any two overlap or one passes the bar's edge. */
  function drawn() {
    const bar = page.getByRole('menubar').element()
    const edge = bar.getBoundingClientRect()
    const boxes = [...bar.querySelectorAll<HTMLElement>('.ui-menubar-trigger')]
      .filter((trigger) => getComputedStyle(trigger).display !== 'none')
      .map((trigger) => trigger.getBoundingClientRect())
    const clash = boxes.some(
      (box, index) =>
        box.left < edge.left - 0.5 ||
        box.right > edge.right + 0.5 ||
        boxes
          .slice(index + 1)
          .some((other) => Math.min(box.right, other.right) - Math.max(box.left, other.left) > 0.5),
    )
    return { count: boxes.length, clash }
  }

  it('drops icons, then shows the end by its icon, then moves the last items into "Mais"', async () => {
    const container = document.createElement('div')
    container.style.width = '1000px'
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <MenuBar label="Áreas" menus={many} more={{ label: 'Mais', name: 'Mais áreas' }} />,
      )
      await Promise.resolve()
    })
    const bar = page.getByRole('menubar')
    await expect.element(bar).toHaveAttribute('data-fit', 'full')
    expect(drawn()).toEqual({ count: 8, clash: false })

    for (const width of [900, 700, 560, 420, 340]) {
      container.style.width = `${String(width)}px`
      await expect.poll(() => drawn().clash).toBe(false)
    }
    // At 340px only a few areas are left on the bar; the rest, the place on screen too, are in "Mais".
    await expect.element(bar).toHaveAttribute('data-fit', 'compact')
    const more = bar.getByRole('menuitem', { name: 'Mais áreas' })
    await expect.element(more).toBeVisible()
    await expect.element(more).toHaveAttribute('data-holds-current')
    await expect.element(bar.getByRole('menuitem', { name: 'Configurações' })).toBeVisible()
    const trigger = (id: string) => bar.element().querySelector(`[data-motion-key="${id}"]`)
    expect(trigger('Blog')).toHaveAttribute('data-overflow')
    expect(trigger('Blog')).toBeDisabled()

    // The keyboard goes over what is shown only: from the last area shown, Right reaches "Mais".
    const shown = [
      ...bar.element().querySelectorAll<HTMLElement>('[data-movable]:not([data-overflow])'),
    ]
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.length).toBeLessThan(names.length)
    shown.at(-1)?.focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(more).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    const blog = page.getByRole('menu').getByRole('menuitem', { name: 'Blog' })
    await expect.element(blog).toHaveAttribute('aria-current', 'page')
    await userEvent.keyboard('{Escape}')

    container.style.width = '1000px'
    await expect.element(bar).toHaveAttribute('data-fit', 'full')
    expect(bar.element().querySelector('[data-more]')).toHaveAttribute('data-overflow')
    expect(trigger('Blog')).not.toHaveAttribute('data-overflow')
    expect(drawn()).toEqual({ count: 8, clash: false })
  })
})
