import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { CoursesServices } from '@/features/courses'
import { useHighlighter } from '@/features/courses/marks/Highlighter'
import { createNotesRuntime, NoteReader, type NotesRuntime } from '@/features/notes'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { TooltipProvider } from '@/ui'
import type { VaultPath } from '@/platform/types'
import { SessionProvider, createSession, type Session } from '@/session'
import {
  createEventOutbox,
  createIndex,
  createMemoryIndexCache,
  createVault,
  newMarkChangeEvent,
  newMarkEvent,
  recordEvent,
  whenIdle,
  type LogEvent,
  type VaultIndexHandle,
} from '@/vault'

// The highlighter of a lesson read on its course's screen: a selection gets a toolbar, a mark is
// drawn over the text and written to the event log (never to the lesson), a comment shows in a
// balloon on hover and keyboard focus, and a mark's card changes or removes it, with "Desfazer".

const LESSON: VaultPath = 'courses/grafos/01-introducao.md'

const FILE = [
  '---',
  'type: lesson',
  'id: aula-introducao',
  'course: c-grafos',
  'title: Introdução aos grafos',
  '---',
  'Um grafo é um conjunto de vértices ligados por arestas.',
  '',
  'Uma **árvore** é um grafo conexo sem ciclos, e toda árvore tem uma raiz.',
  '',
  'Caminhos levam de um vértice a outro.',
  '',
].join('\n')

let root: Root | undefined
let session: Session | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  document.body.replaceChildren()
})

// Stable, as the app's are: a new callback would make the reader draw the lesson anew.
const nothing = () => undefined

function Harness({ runtime, services }: { runtime: NotesRuntime; services: CoursesServices }) {
  const body = useRef<HTMLDivElement>(null)
  const highlighter = useHighlighter({
    lesson: 'aula-introducao',
    course: 'c-grafos',
    path: LESSON,
    services,
    root: body,
  })
  return (
    <>
      <div className="harness-head">{highlighter.list}</div>
      <div ref={body}>
        <NoteReader
          runtime={runtime}
          path={LESSON}
          label="Texto da aula"
          open={nothing}
          announce={nothing}
          apple={false}
          {...(highlighter.annotations === undefined
            ? {}
            : { annotations: highlighter.annotations })}
        />
      </div>
      {highlighter.layer}
    </>
  )
}

/** `hold`: the log's writes wait for it (a slow disk). */
async function mount(options: { hold?: Promise<void> } = {}) {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  const vault = await createVault(fs)
  await fs.write(LESSON, FILE)
  const made: { index: VaultIndexHandle | null } = { index: null }
  session = createSession(platform, {
    save: () => undefined,
    createIndex: (open) => {
      made.index = createIndex(open.fs, open.info.vaultId, createMemoryIndexCache())
      return made.index
    },
  })
  await session.open()
  if (made.index === null) throw new Error('no index')
  await whenIdle(made.index)
  const before = await fs.readText(LESSON)

  const outbox = createEventOutbox(platform.local, vault.info.vaultId)
  const recorded: LogEvent[] = []
  const write = async (event: LogEvent) => {
    recorded.push(event)
    await options.hold
    return recordEvent(fs, outbox, 'device-a', event)
  }
  const announce = vi.fn<CoursesServices['announce']>()
  const services: CoursesServices = {
    vaultId: vault.info.vaultId,
    local: platform.local,
    recordActivity: () => Promise.reject(new Error('not here')),
    recordLessonDone: () => Promise.reject(new Error('not here')),
    recordMark: (input, made) => {
      const event = newMarkEvent(input, 'device-a')
      made(event)
      return write(event)
    },
    recordMarkChange: (input, made) => {
      const event = newMarkChangeEvent(input, 'device-a')
      made(event)
      return write(event)
    },
    lessonMarks: { set: () => undefined, get: () => null },
    announce,
    courseHref: () => '#/courses/grafos',
    openCourse: () => undefined,
    lessonHref: () => '#/courses/grafos/01-introducao',
    readLesson: () => undefined,
    editLesson: () => undefined,
    openLink: () => undefined,
    runShortcut: { label: 'Ctrl+↵', aria: 'Control+Enter' },
    askTrashCourse: () => undefined,
    trashCourse: () => Promise.resolve({ ok: true }),
  }
  const runtime = createNotesRuntime({
    vaultId: vault.info.vaultId,
    fs,
    local: platform.local,
    recovery: null,
    index: session.index,
    subscribeIndex: session.subscribeIndex,
    registerPendingWrite: session.registerPendingWrite,
  })
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <TooltipProvider>
        <Harness runtime={runtime} services={services} />
      </TooltipProvider>
    </SessionProvider>,
  )
  const prose = await vi.waitFor(() => {
    const found = host.querySelector<HTMLElement>('.note-prose')
    if (found?.textContent.includes('Caminhos') !== true) throw new Error('not read yet')
    return found
  })
  return { fs, before, host, prose, recorded, announce, runtime }
}

/** Selects the `needle` in the text (as a pointer would leave it), across marks drawn over it. */
function select(prose: HTMLElement, needle: string): void {
  const nodes: { node: Text; from: number }[] = []
  let flat = ''
  const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.parentElement?.closest('[data-mark-handle]') != null) continue
    nodes.push({ node: node as Text, from: flat.length })
    flat += node.textContent ?? ''
  }
  const at = flat.indexOf(needle)
  if (at < 0) throw new Error(`"${needle}" is not in the text`)
  const place = (offset: number, end: boolean) => {
    const found = nodes.find(
      ({ node, from }) =>
        (end ? offset > from : offset >= from) && offset <= from + node.data.length,
    )
    if (found === undefined) throw new Error('no text there')
    return [found.node, offset - found.from] as const
  }
  const range = document.createRange()
  range.setStart(...place(at, false))
  range.setEnd(...place(at + needle.length, true))
  const selection = document.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function marksOf(prose: HTMLElement): HTMLElement[] {
  return [...prose.querySelectorAll<HTMLElement>('mark.rm-mark')]
}

describe('the highlighter of a lesson', () => {
  it('marks a selection in a colour, in the log and never in the lesson', async () => {
    const { fs, before, prose, recorded } = await mount()
    select(prose, 'conjunto de vértices')
    const toolbar = page.getByRole('toolbar', { name: 'Marca-texto' })
    await expect.element(toolbar).toBeVisible()
    await toolbar.getByRole('button', { name: 'Marcar em verde' }).click()

    await vi.waitFor(() => {
      expect(marksOf(prose).map((mark) => [mark.textContent, mark.dataset['color']])).toEqual([
        ['conjunto de vértices', 'green'],
      ])
    })
    await expect.element(page.getByRole('toolbar', { name: 'Marca-texto' })).not.toBeInTheDocument()
    expect(prose.querySelector('[data-mark-handle]')?.getAttribute('aria-label')).toBe(
      'Marca verde',
    )
    const [event] = recorded
    expect(event).toMatchObject({
      type: 'mark',
      lesson: 'aula-introducao',
      course: 'c-grafos',
      color: 'green',
      anchor: { exact: 'conjunto de vértices', prefix: 'Um grafo é um ' },
    })
    // The lesson's file is as it was.
    expect((await fs.readText(LESSON)).text).toBe(before.text)
  })

  it('keeps a passage selected while the previous mark is still being written', async () => {
    let release: () => void = () => undefined
    const hold = new Promise<void>((resolve) => {
      release = resolve
    })
    const { prose } = await mount({ hold })
    select(prose, 'conjunto de vértices')
    await page
      .getByRole('toolbar', { name: 'Marca-texto' })
      .getByRole('button', { name: 'Marcar em verde' })
      .click()
    await vi.waitFor(() => {
      expect(marksOf(prose).map((mark) => mark.textContent)).toEqual(['conjunto de vértices'])
    })

    // The next passage, chosen before the disk answers: the write ending leaves it alone.
    select(prose, 'Caminhos levam')
    await expect.element(page.getByRole('toolbar', { name: 'Marca-texto' })).toBeVisible()
    await new Promise((resolve) => setTimeout(resolve, 200))
    release()
    // The write ends, and the index's answer draws the first mark anew under the selection.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(document.getSelection()?.toString().trim()).toBe('Caminhos levam')
    await expect.element(page.getByRole('toolbar', { name: 'Marca-texto' })).toBeVisible()
  })

  it('marks across bold text and paragraphs', async () => {
    const { prose, recorded } = await mount()
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      nodes.push(node as Text)
    }
    const start = nodes.find((node) => node.data.includes('arestas'))
    const end = nodes.find((node) => node.data.includes('conexo'))
    if (start === undefined || end === undefined) throw new Error('text not found')
    const range = document.createRange()
    range.setStart(start, start.data.indexOf('arestas'))
    range.setEnd(end, end.data.indexOf('conexo') + 'conexo'.length)
    document.getSelection()?.removeAllRanges()
    document.getSelection()?.addRange(range)
    await page.getByRole('button', { name: 'Marcar em azul' }).click()
    await vi.waitFor(() => {
      expect(marksOf(prose).map((mark) => mark.textContent)).toEqual([
        'arestas.',
        'Uma ',
        'árvore',
        ' é um grafo conexo',
      ])
    })
    expect(recorded[0]).toMatchObject({
      anchor: { exact: 'arestas.\nUma árvore é um grafo conexo' },
    })
  })

  it('comments a selection, shows the comment on hover and focus, and closes it with Escape', async () => {
    const { prose, recorded } = await mount()
    select(prose, 'toda árvore tem uma raiz')
    await page.getByRole('button', { name: 'Comentar' }).click()
    const field = page.getByRole('textbox', { name: 'Comentário' })
    await expect.element(field).toHaveFocus()
    await userEvent.keyboard('Rever antes da prova')
    await page.getByRole('button', { name: 'Salvar' }).click()

    const handle = await vi.waitFor(() => {
      const found = prose.querySelector<HTMLElement>('[data-mark-handle]')
      if (found === null) throw new Error('no handle yet')
      return found
    })
    expect(handle.getAttribute('aria-label')).toBe('Marca amarela com comentário')
    expect(recorded[0]).toMatchObject({ comment: 'Rever antes da prova', color: 'yellow' })

    // The pointer over the mark shows the comment; Escape hides it without moving anything.
    const mark = marksOf(prose)[0]
    if (mark === undefined) throw new Error('no mark')
    await userEvent.hover(mark)
    const balloon = page.getByRole('tooltip')
    await expect.element(balloon).toHaveTextContent('Rever antes da prova')
    await userEvent.keyboard('{Escape}')
    await expect.element(balloon).not.toBeInTheDocument()
    await userEvent.unhover(mark)

    // The keyboard on the handle shows it too, and Enter opens the mark's card. (Focus is put on
    // the handle after a key press: WebKit on macOS does not Tab to buttons by default.)
    // (Saving the comment left the keyboard on the handle; it leaves and comes back.)
    expect(document.activeElement).toBe(handle)
    handle.blur()
    await userEvent.keyboard('{Shift}')
    handle.focus()
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('Rever antes da prova')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('dialog', { name: 'Marca amarela' })).toBeVisible()
  })

  it('changes a mark’s colour and comment, and removes it with Desfazer', async () => {
    const { prose, announce } = await mount()
    select(prose, 'Caminhos levam')
    await page.getByRole('button', { name: 'Marcar em rosa' }).click()
    const mark = await vi.waitFor(() => {
      const found = marksOf(prose)[0]
      if (found === undefined) throw new Error('no mark yet')
      return found
    })
    await userEvent.click(mark)
    const card = page.getByRole('dialog', { name: 'Marca rosa' })
    await expect.element(card).toBeVisible()
    await card.getByRole('button', { name: 'Roxo' }).click()
    await vi.waitFor(() => {
      expect(marksOf(prose)[0]?.dataset['color']).toBe('purple')
    })
    const purple = page.getByRole('dialog', { name: 'Marca roxa' })
    await purple.getByRole('button', { name: 'Comentar' }).click()
    await userEvent.keyboard('Ver o capítulo 3')
    await purple.getByRole('button', { name: 'Salvar' }).click()
    await expect.element(purple.getByText('Ver o capítulo 3')).toBeVisible()
    await purple.getByRole('button', { name: 'Remover marca' }).click()
    await vi.waitFor(() => {
      expect(marksOf(prose)).toEqual([])
    })
    const call = announce.mock.calls.find(([message]) => message === 'Marca removida.')
    expect(call?.[2]?.action?.label).toBe('Desfazer')
    call?.[2]?.action?.run()
    await vi.waitFor(() => {
      expect(marksOf(prose).map((element) => element.dataset['color'])).toEqual(['purple'])
    })
    expect(prose.querySelector('[data-mark-handle]')?.getAttribute('aria-label')).toBe(
      'Marca roxa com comentário',
    )
  })

  it('reaches the toolbar with Alt+F10 after a keyboard selection', async () => {
    const { prose } = await mount()
    prose.focus()
    // A key pressed before the selection changes: the selection is the keyboard's.
    await userEvent.keyboard('{ArrowRight}')
    select(prose, 'vértices ligados')
    const toolbar = page.getByRole('toolbar', { name: 'Marca-texto' })
    await expect.element(toolbar).toBeVisible()
    await expect.element(page.getByText('Alt+F10 leva ao marca-texto')).toBeVisible()
    await userEvent.keyboard('{Alt>}{F10}{/Alt}')
    await expect.element(toolbar.getByRole('button', { name: 'Marcar em amarelo' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(toolbar.getByRole('button', { name: 'Marcar em verde' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => {
      expect(marksOf(prose).map((mark) => mark.dataset['color'])).toEqual(['green'])
    })
    // The keyboard is on the new mark's handle.
    await vi.waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Marca verde')
    })
  })

  it('draws overlapping marks newest on top, each with its own handle, and lists them', async () => {
    const { prose } = await mount()
    select(prose, 'grafo conexo sem ciclos')
    await page.getByRole('button', { name: 'Marcar em amarelo' }).click()
    await vi.waitFor(() => {
      expect(marksOf(prose)).toHaveLength(1)
    })
    select(prose, 'sem ciclos, e toda')
    await page.getByRole('button', { name: 'Marcar em azul' }).click()
    await vi.waitFor(() => {
      expect(marksOf(prose).map((mark) => [mark.textContent, mark.dataset['color']])).toEqual([
        ['grafo conexo ', 'yellow'],
        ['sem ciclos', 'blue'],
        [', e toda', 'blue'],
      ])
    })
    expect(prose.querySelectorAll('[data-mark-handle]')).toHaveLength(2)
    // A selection inside one mark acts on it: the toolbar shows its colour as pressed.
    select(prose, 'conexo')
    await expect
      .element(page.getByRole('button', { name: 'Marcar em amarelo' }))
      .toHaveAttribute('aria-pressed', 'true')
    document.getSelection()?.removeAllRanges()

    await page.getByRole('button', { name: 'Marcas (2)' }).click()
    const list = page.getByRole('dialog', { name: 'Marcas da aula' })
    await expect.element(list.getByText('grafo conexo sem ciclos')).toBeVisible()
    await expect.element(list.getByText('sem ciclos, e toda')).toBeVisible()
  })

  // The owner's report (2026-12-08): the comment box opened from a mark's card was cut off.
  for (const [width, height] of [
    [1024, 720],
    [1024, 360],
    [400, 420],
  ] as const) {
    it(`shows the whole comment box of a mark's card in a ${String(width)}×${String(height)} window`, async () => {
      await page.viewport(width, height)
      const { prose } = await mount()
      select(prose, 'Caminhos levam')
      await page
        .getByRole('toolbar', { name: 'Marca-texto' })
        .getByRole('button', { name: 'Marcar em verde' })
        .click()
      await vi.waitFor(() => {
        expect(marksOf(prose)).toHaveLength(1)
      })
      marksOf(prose)[0]?.click()
      const card = page.getByRole('dialog', { name: 'Marca verde' })
      await card.getByRole('button', { name: 'Comentar' }).click()
      await expect.element(page.getByRole('textbox', { name: 'Comentário' })).toBeVisible()
      await new Promise((resolve) => setTimeout(resolve, 200))

      const box = card.element().getBoundingClientRect()
      const inside = (outer: DOMRect, inner: DOMRect) =>
        inner.left >= outer.left - 0.5 &&
        inner.top >= outer.top - 0.5 &&
        inner.right <= outer.right + 0.5 &&
        inner.bottom <= outer.bottom + 0.5
      const screen = new DOMRect(0, 0, window.innerWidth, window.innerHeight)
      expect(inside(screen, box), 'the card is on the screen').toBe(true)
      // The card scrolls what does not fit; what it shows is not cut on the sides.
      const visible = card.element().getBoundingClientRect()
      for (const part of [
        page.getByRole('textbox', { name: 'Comentário' }),
        card.getByRole('button', { name: 'Salvar' }),
        card.getByRole('button', { name: 'Cancelar' }),
        card.getByRole('button', { name: 'Fechar' }),
      ]) {
        const rect = part.element().getBoundingClientRect()
        expect(rect.left >= visible.left && rect.right <= visible.right, 'not cut sideways').toBe(
          true,
        )
      }
      expect(card.element().scrollWidth, 'nothing wider than the card').toBeLessThanOrEqual(
        card.element().clientWidth,
      )
    })
  }
})
