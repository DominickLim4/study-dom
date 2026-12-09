import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { ActivityBlock, type CoursesServices } from '@/features/courses'
import { createNotesRuntime, NoteReader, type FencedBlockProps } from '@/features/notes'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultPath } from '@/platform/types'
import { SessionProvider, createSession, type Session } from '@/session'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  whenIdle,
  type RecordResult,
  type VaultIndexHandle,
} from '@/vault'

// L4: a lesson on its course's screen is read, not edited. Opening it, scrolling, answering its
// activities and running its code block never write the lesson's file (nor anything else: the
// answers go to the event log through the app, here a stand-in).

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
  ...Array.from(
    { length: 12 },
    (_, n) => `Parágrafo ${String(n + 1)} sobre vértices, arestas e caminhos entre eles.`,
  ).flatMap((line) => [line, '']),
  '```js',
  "console.log('vértices: ' + [1, 2, 3].length)",
  '```',
  '',
  '```quiz',
  'id: q-1',
  'question: Do que um grafo é feito?',
  'options: ["Só de vértices", "Vértices e arestas"]',
  'answer: 1',
  '```',
  '',
  '```card',
  'id: c-1',
  'front: O que é um grafo?',
  'back: Vértices ligados por arestas.',
  '```',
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

async function mount() {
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
  const before = await fs.stat(LESSON)
  // Every change made to the vault from here on, through any handle.
  const changes: VaultPath[] = []
  const stopWatching = fs.watch((paths) => {
    changes.push(...paths)
  })

  const recordActivity = vi.fn((): Promise<RecordResult> =>
    Promise.resolve({ status: 'written', path: '.studydom/log/x' }),
  )
  const services: CoursesServices = {
    vaultId: vault.info.vaultId,
    local: platform.local,
    recordActivity,
    recordLessonDone: () => Promise.resolve({ status: 'written', path: '.studydom/log/x' }),
    recordMark: () => Promise.resolve({ status: 'written', path: '.studydom/log/x' }),
    recordMarkChange: () => Promise.resolve({ status: 'written', path: '.studydom/log/x' }),
    lessonMarks: { set: () => undefined, get: () => null },
    announce: () => undefined,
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
  function Activity(props: FencedBlockProps) {
    return <ActivityBlock {...props} services={services} />
  }
  const current = session
  const runtime = createNotesRuntime({
    vaultId: vault.info.vaultId,
    fs,
    local: platform.local,
    recovery: null,
    index: current.index,
    subscribeIndex: current.subscribeIndex,
    registerPendingWrite: current.registerPendingWrite,
    blocks: { quiz: Activity, card: Activity, exercise: Activity },
  })
  const host = document.createElement('div')
  host.style.height = '400px'
  host.style.overflow = 'auto'
  document.body.append(host)
  root = createRoot(host)
  root.render(
    <SessionProvider session={current} storage={platform.storage}>
      <NoteReader
        runtime={runtime}
        path={LESSON}
        label="Texto da aula Introdução aos grafos"
        open={() => undefined}
        announce={() => undefined}
        apple={false}
      />
    </SessionProvider>,
  )
  return { fs, before, host, changes, stopWatching, recordActivity, runtime }
}

describe('a lesson read on its course’s screen', () => {
  it('is not editable, and reading, scrolling, answering and running write nothing', async () => {
    const { fs, before, host, changes, stopWatching, recordActivity, runtime } = await mount()
    const prose = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('.note-prose')
      if (found?.textContent.includes('Parágrafo 12') !== true) {
        throw new Error('not read yet')
      }
      return found
    })
    expect(prose.getAttribute('contenteditable')).toBe('false')
    expect(prose.getAttribute('aria-label')).toBe('Texto da aula Introdução aos grafos')

    // Scrolling, and keys pressed on the text, change nothing.
    host.scrollTop = host.scrollHeight
    await userEvent.click(prose.querySelector('p') ?? prose)
    // (Not Backspace: on a page that is not edited, WebKit takes it as "go back".)
    await userEvent.keyboard('xyz{Enter}')
    expect(prose.textContent).not.toContain('xyz')

    // The quiz is answered, wrong then right: each check is an event, not a change of the file.
    const quiz = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('.crs-act[data-kind="quiz"]')
      if (found === null) throw new Error('quiz not drawn yet')
      return found
    }, 15_000)
    const inQuiz = page.elementLocator(quiz)
    await inQuiz.getByRole('radio', { name: 'Só de vértices' }).click()
    await inQuiz.getByRole('button', { name: 'Verificar' }).click()
    await expect.element(inQuiz.getByText('Ainda não.')).toBeVisible()
    await inQuiz.getByRole('button', { name: 'Tentar de novo' }).click()
    await inQuiz.getByRole('radio', { name: 'Vértices e arestas' }).click()
    await inQuiz.getByRole('button', { name: 'Verificar' }).click()
    await expect.element(inQuiz.getByText('Certo.')).toBeVisible()
    expect(recordActivity).toHaveBeenCalledTimes(2)
    // Right: nothing to try again; answering once more stays a quiet choice.
    await expect
      .element(inQuiz.getByRole('button', { name: 'Tentar de novo' }))
      .not.toBeInTheDocument()
    await expect.element(inQuiz.getByRole('button', { name: 'Responder de novo' })).toBeVisible()

    // The card turns.
    const cardElement = host.querySelector<HTMLElement>('.crs-act[data-kind="card"]')
    if (cardElement === null) throw new Error('no card')
    const card = page.elementLocator(cardElement)
    await card.getByRole('button', { name: 'Mostrar resposta' }).click()
    await expect.element(card.getByText('Vértices ligados por arestas.')).toBeVisible()

    // The code block runs in the isolated runner; its output is view state.
    const run = await vi.waitFor(() => {
      const found = host.querySelector<HTMLButtonElement>('.note-code-run')
      if (found === null) throw new Error('no run button yet')
      return found
    })
    await userEvent.click(run)
    await vi.waitFor(
      () => {
        expect(host.textContent).toContain('vértices: 3')
      },
      { timeout: 20_000 },
    )

    // A moment for anything that would save late (the notes save 600 ms after a change).
    await new Promise((resolve) => setTimeout(resolve, 900))
    stopWatching()
    expect(changes).toEqual([])
    const after = await fs.readText(LESSON)
    expect(after.text).toBe(FILE)
    expect(after.stat).toEqual(before)
    // Nothing was opened for editing either.
    expect(runtime.workspace.getSnapshot().entries.size).toBe(0)
    runtime.dispose()
  })
})
