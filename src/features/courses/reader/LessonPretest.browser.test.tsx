import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultPath } from '@/platform/types'
import { SessionProvider, createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { LessonPretest } from './LessonPretest'

// "Antes de ler": the lesson's first quizzes, answered or skipped, and nothing written anywhere.

const LESSON: VaultPath = 'courses/grafos/01-introducao.md'

const quiz = (id: string, question: string) =>
  [
    '```quiz',
    `id: ${id}`,
    `question: ${question}`,
    'options: ["Só de vértices", "Vértices e arestas"]',
    'answer: 1',
    '```',
    '',
  ].join('\n')

const FILE = [
  '---',
  'type: lesson',
  'id: aula-introducao',
  'course: c-grafos',
  'title: Introdução aos grafos',
  '---',
  'Um grafo é um conjunto de vértices ligados por arestas.',
  '',
  quiz('q-1', 'Do que um grafo é feito?'),
  quiz('q-2', 'O que liga dois vértices?'),
  quiz('q-3', 'Um grafo pode ter laços?'),
  quiz('q-4', 'Quarta pergunta, que fica de fora?'),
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

async function mount(text: string = FILE) {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs)
  await fs.write(LESSON, text)
  session = createSession(platform, {
    save: () => undefined,
    createIndex: (open) => createIndex(open.fs, open.info.vaultId, createMemoryIndexCache()),
  })
  await session.open()
  const changes: VaultPath[] = []
  const stop = fs.watch((paths) => {
    changes.push(...paths)
  })
  const onDone = vi.fn()
  const onUnavailable = vi.fn()
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <LessonPretest path={LESSON} onDone={onDone} onUnavailable={onUnavailable} />
    </SessionProvider>,
  )
  return { onDone, onUnavailable, changes, stop }
}

describe('Antes de ler', () => {
  it('asks the lesson’s first three quizzes, says why in a line, and records nothing', async () => {
    const { onDone, changes, stop } = await mount()
    const step = page.getByRole('region', { name: 'Antes de ler' })
    await expect.element(step).toBeVisible()
    await expect
      .element(step.getByText('Tente responder antes de ler: errar agora ajuda a fixar a aula.'))
      .toBeVisible()
    await expect.element(step.getByText('Do que um grafo é feito?')).toBeVisible()
    await expect.element(step.getByText('Um grafo pode ter laços?')).toBeVisible()
    expect(step.getByText('Quarta pergunta, que fica de fora?').query()).toBeNull()
    await expect.element(step.getByText('0 de 3 respondidas')).toBeVisible()

    const first = step.getByRole('radiogroup', { name: 'Do que um grafo é feito?' })
    await first.getByRole('radio', { name: 'Só de vértices' }).click()
    await step.getByRole('button', { name: 'Verificar' }).first().click()
    await expect.element(step.getByText('Ainda não.')).toBeVisible()
    await expect.element(step.getByText('1 de 3 respondidas')).toBeVisible()

    await step.getByRole('button', { name: 'Ler a aula' }).click()
    expect(onDone).toHaveBeenCalledTimes(1)
    await new Promise((resolve) => setTimeout(resolve, 300))
    stop()
    // Answering before reading writes nothing: no log event, no file.
    expect(changes).toEqual([])
  })

  it('is skipped with one click', async () => {
    const { onDone } = await mount()
    await page.getByRole('button', { name: 'Pular' }).click()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('gives way to the text when the lesson has no quiz it can read', async () => {
    const { onUnavailable, onDone } = await mount('---\ntype: lesson\nid: x\n---\nSó texto.\n')
    await vi.waitFor(() => {
      expect(onUnavailable).toHaveBeenCalledTimes(1)
    })
    expect(onDone).not.toHaveBeenCalled()
  })
})
