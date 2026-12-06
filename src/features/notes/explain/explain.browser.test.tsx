import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { createExplainDrafts } from './drafts'
import { ExplainView, type ExplainViewProps } from './ExplainView'
import type { KeepOutcome } from './keep'

// "Explicar de memória" on screen: the note hidden behind a blank field that takes the focus, the
// draft kept on the device while typing, "Comparar" beside the note, "Guardar", "Descartar" (asked
// first) and "Voltar à nota".

const PATH = 'notes/Árvores.md'
let root: Root | undefined

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  root = undefined
  document.body.replaceChildren()
})

interface Mounted {
  closed: () => number
  announced: string[]
  kept: string[]
  local: LocalStore
}

function mount(
  overrides: Partial<ExplainViewProps> = {},
  local: LocalStore = createMemoryPlatform().local,
  outcome: KeepOutcome = { kept: true, daily: 'daily/2026-12-06.md', studied: 'saved' },
): Mounted {
  let closed = 0
  const announced: string[] = []
  const kept: string[] = []
  const props: ExplainViewProps = {
    path: PATH,
    title: 'Árvores',
    drafts: createExplainDrafts(local, 'v1'),
    initial: null,
    keep: (text) => {
      kept.push(text)
      return Promise.resolve(outcome)
    },
    note: <p>Texto escondido da nota.</p>,
    announce: (message) => {
      announced.push(message)
    },
    onClose: () => {
      closed++
    },
    ...overrides,
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  const mounted = root
  act(() => {
    mounted.render(<ExplainView {...props} />)
  })
  return { closed: () => closed, announced, kept, local }
}

function field(): HTMLTextAreaElement {
  const found = document.querySelector<HTMLTextAreaElement>('textarea')
  if (found === null) throw new Error('no field')
  return found
}

function button(name: string | RegExp): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
    (candidate) => {
      const label = (candidate.getAttribute('aria-label') ?? candidate.textContent).trim()
      return typeof name === 'string' ? label === name : name.test(label)
    },
  )
  if (found === undefined) throw new Error(`no button ${String(name)}`)
  return found
}

describe('ExplainView', () => {
  it('hides the note and takes the focus in an empty, labelled field', async () => {
    mount()
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(field())
    })
    expect(field().value).toBe('')
    expect(field().labels[0]?.textContent).toBe('O que você lembra de “Árvores”')
    expect(document.body.textContent).not.toContain('Texto escondido da nota.')
    expect(button('Guardar na nota de hoje').disabled).toBe(true)
  })

  it('keeps the draft on the device while typing, there again on the next page', async () => {
    const { local } = mount()
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(field())
    })
    await userEvent.keyboard('Não tem ciclos')
    await vi.waitFor(async () => {
      expect(await createExplainDrafts(local, 'v1').load(PATH)).toEqual({
        text: 'Não tem ciclos',
        open: true,
      })
    })
    act(() => {
      root?.unmount()
    })
    document.body.replaceChildren()
    mount({ initial: { text: 'Não tem ciclos', open: true } }, local)
    expect(field().value).toBe('Não tem ciclos')
  })

  it('"Comparar" shows the note beside the text, read-only, and hides it again', async () => {
    mount({ initial: { text: 'Lembro algo', open: true } })
    const compare = button('Comparar')
    expect(compare.getAttribute('aria-pressed')).toBe('false')
    compare.click()
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Texto escondido da nota.')
    })
    expect(compare.getAttribute('aria-pressed')).toBe('true')
    expect(field().value).toBe('Lembro algo')
    expect(document.querySelector('[data-comparing]')).not.toBeNull()
    compare.click()
    await vi.waitFor(() => {
      expect(document.body.textContent).not.toContain('Texto escondido da nota.')
    })
  })

  it('"Guardar" keeps the text, forgets the draft and closes, saying what happened', async () => {
    const { local, kept, announced, closed } = mount({
      initial: { text: 'Sem ciclos', open: true },
    })
    button('Guardar na nota de hoje').click()
    await vi.waitFor(() => {
      expect(closed()).toBe(1)
    })
    expect(kept).toEqual(['Sem ciclos'])
    expect(await createExplainDrafts(local, 'v1').load(PATH)).toBeNull()
    expect(announced).toEqual([
      'Explicação guardada na nota de hoje. “Árvores” marcada como estudada.',
    ])
  })

  it('leaves no draft behind when "Guardar" comes right after typing', async () => {
    // As IndexedDB does: one operation after another, each taking a while.
    const memory = createMemoryPlatform().local
    let queue: Promise<unknown> = Promise.resolve()
    const slow = <T,>(run: () => Promise<T>): Promise<T> => {
      const next = queue.then(() => new Promise((resolve) => setTimeout(resolve, 400))).then(run)
      queue = next.catch(() => undefined)
      return next
    }
    const local: LocalStore = {
      get: (key) => slow(() => memory.get(key)),
      set: (key, value) => slow(() => memory.set(key, value)),
      delete: (key) => slow(() => memory.delete(key)),
    }
    const { closed } = mount({}, local)
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(field())
    })
    await userEvent.keyboard('Rápido')
    // Within the moment the draft waits for the typing to rest.
    button('Guardar na nota de hoje').click()
    await vi.waitFor(
      () => {
        expect(closed()).toBe(1)
      },
      { timeout: 4000 },
    )
    await queue
    await new Promise((resolve) => setTimeout(resolve, 500))
    await queue
    expect(await memory.get('explain-draft:v1:notes/árvores.md')).toBeUndefined()
  })

  it('stays open with the text and says why when "Guardar" could not write', async () => {
    const { closed } = mount(
      { initial: { text: 'Sem ciclos', open: true } },
      createMemoryPlatform().local,
      { kept: false, reason: 'blocked', where: 'daily' },
    )
    button('Guardar na nota de hoje').click()
    const alert = await vi.waitFor(() => {
      const found = document.querySelector('[role="alert"]')
      if (found === null) throw new Error('no alert')
      return found
    })
    expect(alert.textContent).toContain('A nota de hoje termina num bloco de código aberto')
    expect(closed()).toBe(0)
    expect(field().value).toBe('Sem ciclos')
  })

  it('says it is the text that leaves a block open, and keeps it to be closed', async () => {
    const { closed } = mount(
      { initial: { text: 'Assim:\n```py\nfila = []', open: true } },
      createMemoryPlatform().local,
      { kept: false, reason: 'blocked', where: 'text' },
    )
    button('Guardar na nota de hoje').click()
    const alert = await vi.waitFor(() => {
      const found = document.querySelector('[role="alert"]')
      if (found === null) throw new Error('no alert')
      return found
    })
    expect(alert.textContent).toContain(
      'Sua explicação deixa um bloco de código ou comentário aberto',
    )
    expect(closed()).toBe(0)
    expect(field().value).toBe('Assim:\n```py\nfila = []')
  })

  it('says a note without an id was not marked as studied', async () => {
    const { announced } = mount(
      { initial: { text: 'Sem ciclos', open: true } },
      createMemoryPlatform().local,
      { kept: true, daily: 'daily/2026-12-06.md', studied: 'no-id' },
    )
    button('Guardar na nota de hoje').click()
    await vi.waitFor(() => {
      expect(announced).toHaveLength(1)
    })
    expect(announced[0]).toContain('não tem id')
  })

  it('"Descartar" asks first, then forgets the draft and closes', async () => {
    const { local, closed } = mount({ initial: { text: 'Rascunho', open: true } })
    await createExplainDrafts(local, 'v1').save(PATH, { text: 'Rascunho', open: true })
    button('Descartar').click()
    const confirm = await vi.waitFor(() => button('Descartar explicação'))
    expect(closed()).toBe(0)
    confirm.click()
    await vi.waitFor(() => {
      expect(closed()).toBe(1)
    })
    expect(await createExplainDrafts(local, 'v1').load(PATH)).toBeNull()
  })

  it('"Voltar à nota" keeps the draft, closed, for later', async () => {
    const { local, closed } = mount({ initial: { text: 'Pela metade', open: true } })
    button('Voltar à nota').click()
    await vi.waitFor(() => {
      expect(closed()).toBe(1)
    })
    expect(await createExplainDrafts(local, 'v1').load(PATH)).toEqual({
      text: 'Pela metade',
      open: false,
    })
  })
})
