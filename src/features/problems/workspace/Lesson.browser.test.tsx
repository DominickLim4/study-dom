import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { SessionProvider, createSession } from '@/session'
import { TooltipProvider } from '@/ui'
import { createIndex, createMemoryIndexCache, createVault, splitFrontmatter } from '@/vault'
import { extractActivities } from '@/vault/lazy'
import { LessonDialog } from './Lesson'

// "O que você errou?" over a real session: what it offers, and what "Guardar lição" writes.

const PATH = 'problems/two-sum/problem.md'
const TEXT = '---\ntype: problem\nid: P1\ntitle: Two Sum\n---\n# Two Sum\n\nEnunciado.\n'

const roots: Root[] = []

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  document.body.replaceChildren()
})

async function mount(): Promise<{ fs: VaultFS; saved: number[]; closed: boolean[] }> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs, new Date(Date.UTC(2026, 11, 6, 12)))
  await fs.write(PATH, TEXT)
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
  })
  await session.open()
  const saved: number[] = []
  const closed: boolean[] = []
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  roots.push(root)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <TooltipProvider>
        <LessonDialog
          open
          onOpenChange={(open) => closed.push(!open)}
          path={PATH}
          title="Two Sum"
          fs={fs}
          onSaved={() => saved.push(1)}
        />
      </TooltipProvider>
    </SessionProvider>,
  )
  return { fs, saved, closed }
}

const lessonField = () => page.getByRole('textbox', { name: 'A lição' })
const questionField = () => page.getByRole('textbox', { name: 'Pergunta do cartão' })

describe('lesson dialog', () => {
  it('opens on the lesson, with a question about the problem already written', async () => {
    await mount()
    await expect.element(page.getByRole('dialog', { name: 'O que você errou?' })).toBeVisible()
    await expect.element(questionField()).toHaveValue('O que não posso esquecer em “Two Sum”?')
    await expect.element(lessonField()).toHaveFocus()
  })

  it('"Guardar lição" adds the card to the statement, keeping what was there', async () => {
    const { fs, saved } = await mount()
    await userEvent.fill(lessonField(), 'Guardar o índice antes de procurar o par.')
    await userEvent.click(page.getByRole('button', { name: 'Guardar lição' }))
    await expect.poll(() => saved.length).toBe(1)
    const text = (await fs.readText(PATH)).text
    expect(text.startsWith(TEXT)).toBe(true)
    const cards = extractActivities(splitFrontmatter(text).body).flatMap((block) =>
      block.activity?.kind === 'card' ? [block.activity] : [],
    )
    expect(cards).toMatchObject([
      {
        front: 'O que não posso esquecer em “Two Sum”?',
        back: 'Guardar o índice antes de procurar o par.',
      },
    ])
  })

  it('asks for the lesson instead of saving an empty card', async () => {
    const { fs, saved } = await mount()
    await userEvent.click(page.getByRole('button', { name: 'Guardar lição' }))
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/Escreva a pergunta e a lição/u)
    await expect.element(lessonField()).toHaveAttribute('aria-invalid', 'true')
    await expect.element(lessonField()).toHaveFocus()
    expect(saved).toEqual([])
    expect((await fs.readText(PATH)).text).toBe(TEXT)
  })

  it('"Agora não" closes without writing', async () => {
    const { fs, closed } = await mount()
    await userEvent.fill(lessonField(), 'Algo')
    await userEvent.click(page.getByRole('button', { name: 'Agora não' }))
    expect(closed).toEqual([true])
    expect((await fs.readText(PATH)).text).toBe(TEXT)
  })
})
