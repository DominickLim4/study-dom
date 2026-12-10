import { createRoot, type Root } from 'react-dom/client'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { ReorderList } from './ReorderList'
import { TooltipProvider } from './Tooltip'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

function Topics({ initial }: { initial: string[] }) {
  const [items, setItems] = useState(initial)
  return (
    <ReorderList
      label="Tópicos"
      items={items}
      itemKey={(item) => item}
      itemName={(item) => item}
      renderItem={(item) => <span className="topic">{item}</span>}
      onMove={(from, to) => {
        setItems((current) => {
          const next = [...current]
          const [moved] = next.splice(from, 1)
          if (moved !== undefined) next.splice(to, 0, moved)
          return next
        })
      }}
    />
  )
}

function mount(initial: string[]): HTMLElement {
  const container = document.createElement('div')
  container.style.width = '480px'
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <TooltipProvider>
      <Topics initial={initial} />
    </TooltipProvider>,
  )
  return container
}

function titles(container: HTMLElement): string[] {
  return [...container.querySelectorAll('.topic')].map((element) => element.textContent)
}

function drag(type: string, target: Element, clientY: number, data: DataTransfer): void {
  const box = target.getBoundingClientRect()
  target.dispatchEvent(
    new DragEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: box.left + 40,
      clientY,
      dataTransfer: data,
    }),
  )
}

async function startDrag(container: HTMLElement, name: string): Promise<DataTransfer> {
  const handle = page.getByRole('button', { name: new RegExp(`^${name}, \\d de \\d: mover`) })
  await expect.element(handle).toBeVisible()
  const data = new DataTransfer()
  const element = handle.element()
  drag('dragstart', element, element.getBoundingClientRect().top + 4, data)
  // Let the drag state render, as a browser does between dragstart and the first dragover.
  await new Promise((resolve) => requestAnimationFrame(resolve))
  expect(container.querySelector('[data-dragging]')).not.toBeNull()
  return data
}

describe('reordering by drag', () => {
  it('drops on the top edge of the first row right after a single dragover, before any render', async () => {
    const container = mount(['Ilhas', 'Heap', 'Grafos'])
    const data = await startDrag(container, 'Grafos')
    const first = container.querySelectorAll('li')[0]
    if (first === undefined) throw new Error('no rows')
    const top = first.getBoundingClientRect().top + 4
    // A fast release: one dragover then the drop in the same task, with no render between them.
    drag('dragover', first, top, data)
    drag('drop', first, top, data)
    drag('dragend', container.querySelectorAll('button[draggable]')[2] ?? first, top, data)

    await expect.poll(() => titles(container)).toEqual(['Grafos', 'Ilhas', 'Heap'])
    expect(container.querySelector('[data-dragging], [data-drop]')).toBeNull()
  })

  it('drops in the gap between two rows', async () => {
    const container = mount(['Ilhas', 'Heap', 'Grafos'])
    const data = await startDrag(container, 'Ilhas')
    const list = container.querySelector('ol')
    const rows = container.querySelectorAll('li')
    const second = rows[1]
    const third = rows[2]
    if (list === null || second === undefined || third === undefined) throw new Error('no rows')
    // Between Heap and Grafos: the pointer is over the list itself, not over a row.
    const gap = (second.getBoundingClientRect().bottom + third.getBoundingClientRect().top) / 2
    expect(document.elementFromPoint(second.getBoundingClientRect().left + 40, gap)).toBe(list)
    drag('dragover', list, gap, data)
    drag('drop', list, gap, data)

    await expect.poll(() => titles(container)).toEqual(['Heap', 'Ilhas', 'Grafos'])
  })

  it('ignores a drop that did not start on one of its handles', async () => {
    const container = mount(['Ilhas', 'Heap', 'Grafos'])
    await expect.element(page.getByRole('list', { name: 'Tópicos' })).toBeVisible()
    const first = container.querySelectorAll('li')[0]
    if (first === undefined) throw new Error('no rows')
    const data = new DataTransfer()
    const top = first.getBoundingClientRect().top + 4
    drag('dragover', first, top, data)
    drag('drop', first, top, data)

    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(titles(container)).toEqual(['Ilhas', 'Heap', 'Grafos'])
  })
})

describe('motion of a move', () => {
  afterEach(() => {
    delete document.documentElement.dataset['motion']
  })

  /** The rows of the list that are moving, by their topic. */
  function moving(container: HTMLElement): string[] {
    return [...container.querySelectorAll<HTMLElement>('.ui-reorder-row')]
      .filter((row) => row.getAnimations().length > 0)
      .map((row) => row.querySelector('.topic')?.textContent ?? '')
  }

  it('slides the rows that changed places from where they were', async () => {
    document.documentElement.dataset['motion'] = 'full'
    const container = mount(['Pilhas', 'Filas', 'Grafos'])
    // The keyboard on the handle (a click does not focus a button in WebKit on macOS).
    const handle = page.getByRole('button', { name: /^Grafos, 3 de 3: mover/u })
    await expect.element(handle).toBeVisible()
    handle.element().focus()
    await userEvent.keyboard('{ArrowUp}')
    await expect.poll(() => titles(container)).toEqual(['Pilhas', 'Grafos', 'Filas'])
    expect(moving(container).sort()).toEqual(['Filas', 'Grafos'])
  })

  it('moves nothing under reduced motion', async () => {
    document.documentElement.dataset['motion'] = 'reduce'
    const container = mount(['Pilhas', 'Filas', 'Grafos'])
    const handle = page.getByRole('button', { name: /^Grafos, 3 de 3: mover/u })
    await expect.element(handle).toBeVisible()
    handle.element().focus()
    await userEvent.keyboard('{ArrowUp}')
    await expect.poll(() => titles(container)).toEqual(['Pilhas', 'Grafos', 'Filas'])
    expect(moving(container)).toEqual([])
  })
})
