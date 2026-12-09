import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { useState } from 'react'
import { ListTools } from './ListTools'

// The row over a long list: the search answers as it is typed and Escape empties it (without
// reaching the screen behind, which would close a pane), the filter is a radio group, and the
// order is a menu whose button says the order chosen.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

type Filter = 'all' | 'doing'
type Sort = 'touched' | 'name'

const COURSES = ['Grafos', 'Redes', 'SQL']

function Tools({ onChange }: { onChange: (state: string) => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('touched')
  onChange(`${query}|${filter}|${sort}`)
  const found = COURSES.filter((one) => one.toLowerCase().includes(query.toLowerCase())).length
  return (
    <ListTools
      status={
        query === '' ? '' : found === 0 ? 'Nenhum curso encontrado' : `${String(found)} cursos`
      }
      label="Organizar os cursos"
      search={{
        label: 'Buscar cursos',
        placeholder: 'Buscar por nome…',
        value: query,
        onChange: setQuery,
      }}
      filter={{
        label: 'Mostrar',
        value: filter,
        options: [
          { value: 'all', label: 'Todos' },
          { value: 'doing', label: 'Em andamento' },
        ],
        onChange: setFilter,
      }}
      sort={{
        label: 'Ordem',
        value: sort,
        options: [
          { value: 'touched', label: 'Mexidos por último' },
          { value: 'name', label: 'Nome' },
        ],
        onChange: setSort,
      }}
    />
  )
}

function mount(onKeyDown: (event: KeyboardEvent) => void = () => undefined) {
  // The screen around the row (React listens on the root itself, so one level up).
  const screen = document.createElement('div')
  screen.addEventListener('keydown', onKeyDown)
  const host = document.createElement('div')
  screen.append(host)
  document.body.append(screen)
  let state = ''
  root = createRoot(host)
  flushSync(() => {
    root?.render(
      <Tools
        onChange={(next) => {
          state = next
        }}
      />,
    )
  })
  return { host, state: () => state }
}

describe('ListTools', () => {
  it('is one named group: a labelled search, a filter and the order it names', () => {
    const { host } = mount()
    const group = host.querySelector('[role="group"]')
    expect(group?.getAttribute('aria-label')).toBe('Organizar os cursos')
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')
    expect(input?.labels?.[0]?.textContent).toBe('Buscar cursos')
    expect(host.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Mostrar')
    const sort = host.querySelector('button[aria-label^="Ordem"]')
    expect(sort?.getAttribute('aria-label')).toBe('Ordem: Mexidos por último')
    expect(sort?.textContent).toContain('Mexidos por último')
  })

  it('searches as it is typed, and Escape empties the search without leaving the row', async () => {
    const outside = vi.fn()
    const { host, state } = mount(outside)
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')
    input?.focus()
    await userEvent.keyboard('grafos')
    expect(state()).toBe('grafos|all|touched')

    await userEvent.keyboard('{Escape}')
    expect(state()).toBe('|all|touched')
    expect(input?.value).toBe('')
    expect(outside).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }))
    expect(document.activeElement).toBe(input)

    // With the search already empty, Escape goes on to the screen.
    await userEvent.keyboard('{Escape}')
    expect(outside).toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }))
  })

  it('says what the search leaves, politely, in one status line', async () => {
    const { host } = mount()
    const status = host.querySelector('[role="status"]')
    expect(status?.textContent).toBe('')
    host.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
    await userEvent.keyboard('r')
    expect(status?.textContent).toBe('2 cursos')
    await userEvent.keyboard('zz')
    expect(status?.textContent).toBe('Nenhum curso encontrado')
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(1)
  })

  it('changes the filter with the arrows and the order from its menu', async () => {
    const { host, state } = mount()
    host.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus()
    // Held down as a person presses it: Radix chooses the option focused while an arrow is down.
    await userEvent.keyboard('{ArrowRight>}')
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe('Em andamento')
    })
    await userEvent.keyboard('{/ArrowRight}')
    expect(state()).toBe('|doing|touched')

    const sort = host.querySelector<HTMLButtonElement>('button[aria-label^="Ordem"]')
    sort?.focus()
    await userEvent.keyboard('{Enter}')
    const name = await vi.waitFor(() => {
      const item = [...document.querySelectorAll('[role="menuitemradio"]')].find(
        (element) => element.textContent === 'Nome',
      )
      if (item === undefined) throw new Error('the menu is not open')
      return item as HTMLElement
    })
    await userEvent.click(name)
    await expect.poll(state).toBe('|doing|name')
    expect(sort?.getAttribute('aria-label')).toBe('Ordem: Nome')
  })
})
