import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { SessionProvider, createSession, type Session } from '@/session'
import { TooltipProvider } from '@/ui'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  whenIdle,
  type IndexEvent,
  type VaultIndexHandle,
} from '@/vault'
import { createFileActions } from '@/features/notes/files/actions'
import { DRAG_KIND_TYPE, DRAG_TYPE } from '@/features/notes/files/FileTree'
import { NotesEntry } from './NotesEntry'

let root: Root | undefined
let session: Session | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
})

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  document.body.replaceChildren()
})

/** `inner`, with index events a test can send as if the index had sent them. */
function driven(inner: VaultIndexHandle): {
  index: VaultIndexHandle
  send: (event: IndexEvent) => void
} {
  const listeners = new Set<(event: IndexEvent) => void>()
  const index = new Proxy(inner, {
    get(target, key) {
      if (key === 'subscribe') {
        return (listener: (event: IndexEvent) => void) => {
          listeners.add(listener)
          const stop = target.subscribe(listener)
          return () => {
            listeners.delete(listener)
            stop()
          }
        }
      }
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? (value as () => unknown).bind(target) : value
    },
  })
  return {
    index,
    send: (event) => {
      for (const listener of [...listeners]) listener(event)
    },
  }
}

async function mount(
  files: Record<VaultPath, string>,
): Promise<{ fs: VaultFS; send: (event: IndexEvent) => void }> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('memory platform always has a vault')
  const vault = await createVault(fs)
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  const made: { index: ReturnType<typeof driven> | null } = { index: null }
  session = createSession(platform, {
    save: () => undefined,
    createIndex: (open) => {
      made.index = driven(createIndex(open.fs, open.info.vaultId, createMemoryIndexCache()))
      return made.index.index
    },
  })
  await session.open()
  if (made.index === null) throw new Error('no index')
  await whenIdle(made.index.index)
  const { send } = made.index
  const current = session
  const actions = createFileActions({
    fs: vault.fs,
    flushPending: (path) => current.flushPending(path),
    workspace: () => Promise.resolve(null),
    report: () => undefined,
    open: () => undefined,
    isShown: () => false,
  })
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <SessionProvider session={current} storage={platform.storage}>
      <TooltipProvider>
        <NotesEntry
          headingRef={() => undefined}
          noteHref={(path) => `#/notes/${encodeURIComponent(path)}`}
          creating={false}
          onCreate={() => undefined}
          onDaily={() => undefined}
          fs={vault.fs}
          files={actions}
        />
      </TooltipProvider>
    </SessionProvider>,
  )
  return { fs: vault.fs, send }
}

/** Waits until the entry shows the empty vault's listing. */
async function listed(): Promise<void> {
  await expect.poll(() => document.querySelector('[data-tour="notes-list"]') !== null).toBe(true)
}

/** A drag event as the browser makes it, carrying `data`. */
function dragEvent(type: string, data: DataTransfer): DragEvent {
  return new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data })
}

const FILES = {
  'notes/Química/Ligações.md': 'Iônica e covalente.\n',
  'notes/Física/Ondas.md': 'Frequência e comprimento de onda.\n',
  'notes/Ideias.md': 'Uma ideia solta sobre grafos.\n',
}

describe('the Notas entry in a browser', () => {
  it('refuses a note dropped on a card from outside the app', async () => {
    const { fs } = await mount(FILES)
    const quimica = page.getByRole('button', { name: /^Química/ })
    await expect.element(quimica).toBeVisible()
    const card = quimica.element()

    // Another page (or another tab of the app) drags something that says it is a note of ours.
    const outside = new DataTransfer()
    outside.setData(DRAG_TYPE, 'notes/Ideias.md')
    outside.setData(DRAG_KIND_TYPE, 'note')
    const enter = dragEvent('dragenter', outside)
    card.dispatchEvent(enter)
    const over = dragEvent('dragover', outside)
    card.dispatchEvent(over)
    expect(enter.defaultPrevented).toBe(false)
    expect(over.defaultPrevented).toBe(false)
    card.dispatchEvent(dragEvent('drop', outside))

    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(await fs.stat('notes/Ideias.md')).not.toBeNull()
    expect(await fs.stat('notes/Química/Ideias.md')).toBeNull()
  })

  it('moves a note dragged from the entry onto a card, as the index knows it', async () => {
    const { fs } = await mount(FILES)
    const quimica = page.getByRole('button', { name: /^Química/ })
    await expect.element(quimica).toBeVisible()
    const note = page.getByRole('link', { name: /^Ideias/ })
    await expect.element(note).toBeVisible()

    const data = new DataTransfer()
    note.element().dispatchEvent(dragEvent('dragstart', data))
    // What the drag says the entry is does not count: the index says it is a note.
    data.setData(DRAG_KIND_TYPE, 'dir')
    const card = quimica.element()
    const enter = dragEvent('dragenter', data)
    card.dispatchEvent(enter)
    expect(enter.defaultPrevented).toBe(true)
    card.dispatchEvent(dragEvent('dragover', data))
    card.dispatchEvent(dragEvent('drop', data))
    note.element().dispatchEvent(dragEvent('dragend', data))

    await expect.poll(() => fs.stat('notes/Química/Ideias.md')).not.toBeNull()
    expect(await fs.stat('notes/Ideias.md')).toBeNull()
  })

  it('never shows the results of the search before while the next one runs', async () => {
    await mount(FILES)
    const search = page.getByRole('searchbox', { name: 'Buscar nas notas' })
    await expect.element(search).toBeVisible()
    await userEvent.fill(search, 'covalente')
    await expect
      .element(page.getByRole('heading', { level: 2, name: '1 nota com “covalente”.' }))
      .toBeVisible()

    // Every state the screen goes through is looked at, however short.
    const input = search.element() as HTMLInputElement
    const stale: string[] = []
    const watch = () => {
      const listed = [...document.querySelectorAll('.entry-list a')].map((a) => a.textContent)
      if (input.value === 'frequência' && listed.some((name) => name.includes('Ligações'))) {
        stale.push(document.querySelector('h2')?.textContent ?? '')
      }
    }
    const observer = new MutationObserver(watch)
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    await userEvent.fill(search, 'frequência')
    watch()
    await expect
      .element(page.getByRole('heading', { level: 2, name: '1 nota com “frequência”.' }))
      .toBeVisible()
    observer.disconnect()
    expect(stale).toEqual([])
  })

  it('shows the prose of a note with a long frontmatter as its excerpt', async () => {
    const frontmatter = Array.from(
      { length: 200 },
      (_, at) => `campo${String(at)}: valor de exemplo ${String(at)}`,
    ).join('\n')
    await mount({ 'notes/Longa.md': `---\n${frontmatter}\n---\nA prosa da nota longa.\n` })
    await expect.element(page.getByText('A prosa da nota longa.')).toBeVisible()
    expect(document.querySelector('.entry-excerpt')?.textContent).toBe('A prosa da nota longa.')
  })

  it('says the listing failed, with a way to read again, when the index fails on an empty vault', async () => {
    const { send } = await mount({})
    await listed()

    send({
      changed: [],
      status: { phase: 'error', indexed: 0, total: 0, error: 'disco', errorCode: 'io' },
    })

    await expect.element(page.getByRole('button', { name: 'Ler tudo de novo' })).toBeVisible()
  })

  it('stops saying so once the index is ready again', async () => {
    const { send } = await mount({})
    await listed()
    send({
      changed: [],
      status: { phase: 'error', indexed: 0, total: 0, error: 'disco', errorCode: 'io' },
    })
    const again = page.getByRole('button', { name: 'Ler tudo de novo' })
    await expect.element(again).toBeVisible()

    send({ changed: [], status: { phase: 'ready', indexed: 0, total: 0 } })

    await expect.element(again).not.toBeInTheDocument()
  })

  it('follows the reading while the index reads everything again', async () => {
    const { send } = await mount({})
    await listed()

    send({ changed: [], status: { phase: 'scanning', indexed: 1, total: 5 } })
    await expect.element(page.getByText('Lendo seus dados: 1 de 5 notas.')).toBeVisible()
    send({ changed: [], status: { phase: 'scanning', indexed: 3, total: 5 } })

    await expect.element(page.getByText('Lendo seus dados: 3 de 5 notas.')).toBeVisible()
  })
})
