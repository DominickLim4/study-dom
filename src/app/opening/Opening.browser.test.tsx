import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { TooltipProvider } from '@/ui'
import { GUIDES_KEY, isOpeningShown } from '@/app/guides/guides'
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
