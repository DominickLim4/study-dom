import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { TooltipProvider } from '@/ui'
import { GUIDES_KEY, isOpeningShown } from '@/app/guides/guides'
import { APP_MODULES, startModules } from '@/app/modules'
import { probeModule } from '@/app/testing/probe-module'
import { Opening } from './Opening'
import { OPENING_KEY } from './opening-state'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  history.replaceState(null, '', location.pathname)
})

function mount(
  local: ReturnType<typeof createMemoryPlatform>['local'],
  hidden?: ReadonlySet<string>,
): void {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <TooltipProvider>
      <Opening local={local} {...(hidden === undefined ? {} : { hidden })} />
    </TooltipProvider>,
  )
}

describe('Opening', () => {
  it('shows once, says so while it is on screen, and is marked done when it ends', async () => {
    const { local } = createMemoryPlatform()
    await local.set(OPENING_KEY, 'pending')
    mount(local)

    const dialog = page.getByRole('dialog', { name: 'Por onde quer começar?' })
    await expect.element(dialog).toBeVisible()
    expect(isOpeningShown()).toBe(true)
    await expect.element(dialog.getByRole('button', { name: /^Roadmaps/ })).toBeVisible()

    await dialog.getByRole('button', { name: /^Roadmaps/ }).click()
    // The area loads behind the layer during the hand-off, before the layer goes.
    await expect.poll(() => location.hash).toBe('#/tracks')
    // Gone after the hand-off, about a second.
    await expect.poll(() => isOpeningShown(), { timeout: 4000 }).toBe(false)
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.poll(() => local.get(OPENING_KEY)).toBe('done')
  })

  it('offers the areas in their order, each with what it is for', async () => {
    const { local } = createMemoryPlatform()
    await local.set(OPENING_KEY, 'pending')
    mount(local)

    const dialog = page.getByRole('dialog', { name: 'Por onde quer começar?' })
    await expect.element(dialog).toBeVisible()
    const balloons = [...document.querySelectorAll<HTMLElement>('.opening-balloon')]
    expect(
      balloons.map((balloon) => [
        balloon.dataset['area'],
        balloon.querySelector('.opening-name')?.textContent,
        balloon.querySelector('.opening-says')?.textContent,
      ]),
    ).toEqual([
      ['notes', 'Notas', 'Escreva e organize o que você aprende.'],
      ['courses', 'Cursos', 'Siga aulas no seu ritmo, uma de cada vez.'],
      ['tracks', 'Roadmaps', 'Desenhe o caminho do que quer aprender.'],
      ['decks', 'Flashcards', 'Memorize com cartões de pergunta e resposta.'],
      ['problems', 'Problemas', 'Pratique resolvendo exercícios de código.'],
      ['tasks', 'Tarefas', 'Anote o que precisa fazer e marque o que fez.'],
      ['blog', 'Blog', 'Conte em posts o que você aprendeu.'],
    ])
    // Each balloon draws its area's icon.
    expect(balloons.every((balloon) => balloon.querySelector('.opening-name svg') !== null)).toBe(
      true,
    )

    await dialog.getByRole('button', { name: /^Blog/ }).click()
    await expect.poll(() => location.hash).toBe('#/blog')
    await expect.poll(() => isOpeningShown(), { timeout: 4000 }).toBe(false)
  })

  it('puts a module’s balloon at the order it declares, with its text', async () => {
    const stop = startModules([...APP_MODULES, probeModule])
    try {
      const { local } = createMemoryPlatform()
      await local.set(OPENING_KEY, 'pending')
      mount(local)
      const dialog = page.getByRole('dialog', { name: 'Por onde quer começar?' })
      await expect.element(dialog.getByRole('button', { name: /^Sonda/ })).toBeVisible()
      const balloons = [...document.querySelectorAll<HTMLElement>('.opening-balloon')]
      expect(balloons.map((balloon) => balloon.dataset['area'])).toEqual([
        'notes',
        'courses',
        'tracks',
        'decks',
        'problems',
        'tasks',
        'sonda',
        'blog',
      ])
      await expect
        .element(dialog.getByRole('button', { name: /^Sonda/ }))
        .toHaveTextContent('SondaTeste cada parte do contrato.')
      await dialog.getByRole('button', { name: /^Sonda/ }).click()
      await expect.poll(() => location.hash).toBe('#/sonda')
      await expect.poll(() => isOpeningShown(), { timeout: 4000 }).toBe(false)
    } finally {
      root?.unmount()
      root = undefined
      stop()
    }
  })

  it('closes with Esc and stays where it is', async () => {
    const { local } = createMemoryPlatform()
    await local.set(OPENING_KEY, 'pending')
    mount(local)

    const dialog = page.getByRole('dialog', { name: 'Por onde quer começar?' })
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog.getByRole('button', { name: 'Pular' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog).not.toBeInTheDocument()
    expect(location.hash).toBe('')
    await expect.poll(() => local.get(OPENING_KEY)).toBe('done')
    expect(isOpeningShown()).toBe(false)
  })

  it('waits on the guides: with them off nothing shows and the device still asks for it', async () => {
    const { local } = createMemoryPlatform()
    await local.set(OPENING_KEY, 'pending')
    await local.set(GUIDES_KEY, 'off')
    mount(local)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(isOpeningShown()).toBe(false)
    expect(await local.get(OPENING_KEY)).toBe('pending')
  })

  it('offers no area hidden from the navigation', async () => {
    const { local } = createMemoryPlatform()
    await local.set(OPENING_KEY, 'pending')
    mount(local, new Set(['decks', 'blog']))

    const dialog = page.getByRole('dialog', { name: 'Por onde quer começar?' })
    await expect.element(dialog.getByRole('button', { name: /^Roadmaps/ })).toBeVisible()
    await expect
      .element(dialog.getByRole('button', { name: /^Flashcards/ }))
      .not.toBeInTheDocument()
    await expect.element(dialog.getByRole('button', { name: /^Blog/ })).not.toBeInTheDocument()
  })
})
