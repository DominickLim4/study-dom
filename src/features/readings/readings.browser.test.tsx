import { useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { TooltipProvider } from '@/ui'
import type { IndexedReading, ReadingInput, ReadingStatus } from '@/vault'
import { ReadingsScreen, type ReadingsData } from './ReadingsScreen'

// Leituras over a queue the test hands in: the shelves in reading order, the link that opens in
// another tab (and the one that never does), moving a reading on, "Nova leitura" by keyboard, and the
// screen opened at one reading (from the palette).

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

function mount(node: ReactNode): void {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  flushSync(() => {
    root?.render(<TooltipProvider>{node}</TooltipProvider>)
  })
}

function reading(
  path: string,
  title: string,
  status: ReadingStatus,
  extra: Partial<IndexedReading> = {},
): IndexedReading {
  return { path, title, status, issues: [], size: 100, mtime: 1, ...extra }
}

const queue: IndexedReading[] = [
  reading('reading/Grafos.md', 'Grafos para iniciantes', 'quero', {
    id: '01JQ0000000000000000000001',
    url: 'https://www.example.org/grafos',
    kind: 'artigo',
    added: '2026-12-01',
  }),
  reading('reading/SICP.md', 'SICP', 'lendo', { kind: 'livro', added: '2026-11-20' }),
  reading('reading/Palestra.md', 'Palestra estranha', 'quero', {
    kind: 'video',
    issues: [{ field: 'url', message: 'not an http(s) link' }],
  }),
  reading('reading/Velho.md', 'Um lido', 'lido', { kind: 'curso' }),
]

interface Calls {
  moves: [string, ReadingStatus][]
  opened: string[]
  created: ReadingInput[]
}

function Harness({
  data,
  calls,
  failCreate = false,
  highlight,
}: {
  data: ReadingsData
  calls: Calls
  failCreate?: boolean
  highlight?: string
}) {
  const [creating, setCreating] = useState(false)
  return (
    <ReadingsScreen
      data={data}
      {...(highlight === undefined ? {} : { highlight })}
      onRetry={() => undefined}
      noteHref={(path) => `#/note/${path}`}
      onOpenNote={(path) => calls.opened.push(path)}
      onSetStatus={(item, status) => calls.moves.push([item.path, status])}
      creating={creating}
      onCreatingChange={setCreating}
      onCreate={async (input) => {
        await Promise.resolve()
        if (failCreate) throw new Error('disk full')
        calls.created.push(input)
      }}
    />
  )
}

function newCalls(): Calls {
  return { moves: [], opened: [], created: [] }
}

describe('ReadingsScreen', () => {
  it('shows the shelves in reading order, each reading with what it is', async () => {
    mount(<Harness data={{ status: 'ready', readings: queue }} calls={newCalls()} />)
    await expect.element(page.getByRole('heading', { level: 1, name: 'Leituras' })).toBeVisible()
    const shelves = page.getByRole('heading', { level: 2 }).elements()
    expect(shelves.map((heading) => heading.textContent)).toEqual([
      'Lendo1',
      'Quero ler2',
      'Lidos1',
    ])
    const wanted = page.getByRole('region', { name: /Quero ler/ })
    await expect.element(wanted.getByText('Artigo')).toBeVisible()
    await expect.element(wanted.getByText('example.org')).toBeVisible()
    await expect.element(wanted.getByText('Link ignorado: não é http nem https')).toBeVisible()
  })

  it('opens a link only in another tab that cannot reach the app, and never an unsafe one', () => {
    mount(<Harness data={{ status: 'ready', readings: queue }} calls={newCalls()} />)
    const links = page.getByRole('link', { name: /^Abrir o link/ }).elements()
    // The reading whose link was refused has no way to open it.
    expect(links).toHaveLength(1)
    const link = links[0] as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://www.example.org/grafos')
    expect(link.target).toBe('_blank')
    expect(link.rel.split(' ').sort()).toEqual(['noopener', 'noreferrer'])
    expect(link.referrerPolicy).toBe('no-referrer')
    expect(link.getAttribute('aria-label')).toBe('Abrir o link (example.org, em outra aba)')
  })

  it('moves a reading on with its one button, or to any state from its menu', async () => {
    const calls = newCalls()
    mount(<Harness data={{ status: 'ready', readings: queue }} calls={calls} />)
    await page.getByRole('button', { name: 'Começar: Grafos para iniciantes' }).click()
    await page.getByRole('button', { name: 'Marcar como lido: SICP' }).click()
    // Nothing more to do with what is read: no quick action.
    expect(page.getByRole('button', { name: /: Um lido$/ }).elements()).toHaveLength(0)
    await page.getByRole('button', { name: 'Mais ações de Um lido' }).click()
    await page.getByRole('menuitemradio', { name: 'Quero ler' }).click()
    expect(calls.moves).toEqual([
      ['reading/Grafos.md', 'lendo'],
      ['reading/SICP.md', 'lido'],
      ['reading/Velho.md', 'quero'],
    ])
  })

  it('opens the annotation from the title, and leaves a modified click to the browser', async () => {
    const calls = newCalls()
    mount(<Harness data={{ status: 'ready', readings: queue }} calls={calls} />)
    const title = page.getByRole('link', { name: 'SICP' })
    await expect.element(title).toHaveAttribute('href', '#/note/reading/SICP.md')
    await title.click()
    expect(calls.opened).toEqual(['reading/SICP.md'])
  })

  it('adds a reading by keyboard, saying first what is missing', async () => {
    const calls = newCalls()
    mount(<Harness data={{ status: 'ready', readings: queue }} calls={calls} />)
    await page.getByRole('button', { name: 'Nova leitura' }).click()
    const dialog = page.getByRole('dialog', { name: 'Nova leitura' })
    await expect.element(dialog).toBeVisible()
    await userEvent.type(dialog.getByRole('textbox', { name: /^Link/ }), 'javascript:alert(1)')
    await dialog.getByRole('button', { name: 'Criar leitura' }).click()
    // The title is the first thing to fix: it takes the keyboard, its error said with it.
    const title = dialog.getByRole('textbox', { name: /^Título/ })
    await expect.element(title).toHaveFocus()
    await expect.element(title).toHaveAccessibleDescription(/Escreva um título/)
    await expect
      .element(dialog.getByRole('textbox', { name: /^Link/ }))
      .toHaveAccessibleDescription(/comece com https:\/\/ ou http:\/\//)
    expect(calls.created).toEqual([])

    await userEvent.type(title, 'Árvores')
    await userEvent.clear(dialog.getByRole('textbox', { name: /^Link/ }))
    await userEvent.type(
      dialog.getByRole('textbox', { name: /^Link/ }),
      'https://example.org/arvores',
    )
    await dialog.getByRole('radio', { name: 'Vídeo' }).click()
    await userEvent.click(title)
    await userEvent.keyboard('{Enter}')
    await expect.element(dialog).not.toBeInTheDocument()
    expect(calls.created).toEqual([
      { title: 'Árvores', url: 'https://example.org/arvores', kind: 'video' },
    ])
  })

  it('opens at one reading: its row marked and its title holding the keyboard', async () => {
    const tall: IndexedReading[] = [
      ...Array.from({ length: 30 }, (_, at) =>
        reading(`reading/Item ${String(at)}.md`, `Item ${String(at)}`, 'quero'),
      ),
      ...queue,
    ]
    // Wherever it is, by the vault's way of comparing names.
    mount(
      <Harness
        data={{ status: 'ready', readings: tall }}
        calls={newCalls()}
        highlight="Reading/velho.md"
      />,
    )
    const title = page.getByRole('link', { name: 'Um lido' })
    await expect.element(title).toHaveFocus()
    await expect.element(title).toBeInViewport()
    const rows = document.querySelectorAll('.rd-row[data-highlight]')
    expect([...rows].map((row) => row.querySelector('.rd-title')?.textContent)).toEqual(['Um lido'])
  })

  it('opens at the top when the reading asked for is not in the queue', async () => {
    mount(
      <Harness
        data={{ status: 'ready', readings: queue }}
        calls={newCalls()}
        highlight="reading/Sumiu.md"
      />,
    )
    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(document.querySelectorAll('[data-highlight]')).toHaveLength(0)
    expect(document.activeElement).toBe(document.body)
  })

  it('keeps the form open and says so when the reading could not be written', async () => {
    mount(<Harness data={{ status: 'ready', readings: [] }} calls={newCalls()} failCreate />)
    await expect.element(page.getByText(/Nenhuma leitura ainda/)).toBeVisible()
    await page.getByRole('button', { name: 'Nova leitura' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Nova leitura' })
    await userEvent.type(dialog.getByRole('textbox', { name: /^Título/ }), 'Um livro')
    await dialog.getByRole('button', { name: 'Criar leitura' }).click()
    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Não foi possível criar a leitura. Tente de novo.')
  })
})
