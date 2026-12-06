import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Tour as TourData } from '@/app/guides/tours'
import { Tour, type TourEnd } from './Tour'

let root: Root | undefined

beforeEach(async () => {
  // Wider than a phone: the balloon sits beside its part rather than as a sheet.
  await page.viewport(1024, 768)
})

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  root = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

const tour: TourData = {
  id: 'tracks',
  area: 'Roadmaps',
  steps: [
    { title: 'Primeiro', text: 'O primeiro passo aponta para o botão.', target: 'first' },
    { title: 'Opcional', text: 'Este passo some sem a sua parte.', target: 'gone', optional: true },
    {
      title: 'Sem alvo',
      text: 'Este passo aponta para algo que não está na tela.',
      target: 'none',
    },
    { title: 'No meio', text: 'Este passo fica no meio da tela.', target: null },
  ],
}

/** The screen under the tour: a button the tour points at and one that had the focus. */
function mount(onEnd: (how: TourEnd) => void): HTMLButtonElement {
  const before = document.createElement('button')
  before.textContent = 'Onde eu estava'
  document.body.append(before)
  before.focus()
  const target = document.createElement('button')
  target.textContent = 'Alvo'
  target.dataset['tour'] = 'first'
  target.style.cssText = 'position: fixed; left: 100px; top: 100px; width: 120px; height: 40px'
  document.body.append(target)
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => {
    root?.render(<Tour tour={tour} here="tracks" onEnd={onEnd} />)
  })
  return before
}

const balloon = () => page.getByRole('dialog', { name: 'Guia de Roadmaps' })

describe('the tour', () => {
  it('is a named dialog that takes the focus, points at its part and counts its steps', async () => {
    mount(vi.fn())
    await expect.element(balloon()).toBeVisible()
    await expect.element(balloon()).toHaveFocus()
    await expect.element(balloon()).toHaveAttribute('aria-modal', 'false')
    await expect.element(page.getByText('1 de 3')).toBeVisible()
    // Placed below the button, with the cut-out's ring around it.
    await expect.element(balloon()).toHaveAttribute('data-side', 'bottom')
    const ring = document.querySelector('.tour-ring')
    expect(ring?.getAttribute('width')).toBe(String(120 + 16))
    expect(page.getByRole('button', { name: 'Voltar' }).elements()).toHaveLength(0)
  })

  it('leaves out an optional step whose part is missing, and centres one with no part', async () => {
    mount(vi.fn())
    await expect.element(balloon()).toBeVisible()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(page.getByRole('heading', { name: 'Sem alvo' })).toBeVisible()
    await expect.element(page.getByText('2 de 3')).toBeVisible()
    await expect.element(balloon()).toHaveAttribute('data-side', 'center')
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(page.getByRole('heading', { name: 'No meio' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Concluir' })).toBeVisible()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.element(page.getByRole('heading', { name: 'Sem alvo' })).toBeVisible()
  })

  it('says each new step to a screen reader', async () => {
    mount(vi.fn())
    await expect.element(balloon()).toBeVisible()
    const live = document.querySelector('.tour-content')
    expect(live?.getAttribute('aria-live')).toBe('polite')
    expect(live?.textContent).toContain('O primeiro passo aponta para o botão.')
  })

  it('ends with Concluir after the last step, and gives the focus back', async () => {
    const onEnd = vi.fn()
    const before = mount(onEnd)
    await expect.element(balloon()).toBeVisible()
    await page.getByRole('button', { name: 'Próximo' }).click()
    await page.getByRole('button', { name: 'Próximo' }).click()
    await page.getByRole('button', { name: 'Concluir' }).click()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onEnd).toHaveBeenCalledWith('done')
    act(() => {
      root?.unmount()
    })
    root = undefined
    expect(document.activeElement).toBe(before)
  })

  it('gives the focus to its opener when it ends, even if a click left the focus on the page', async () => {
    // Safari does not focus a button that is clicked: the page had the focus when the tour started.
    const opener = document.createElement('button')
    opener.textContent = 'Como usar esta tela'
    document.body.append(opener)
    const target = document.createElement('button')
    target.dataset['tour'] = 'first'
    document.body.append(target)
    const host = document.createElement('div')
    document.body.append(host)
    ;(document.activeElement as HTMLElement | null)?.blur()
    expect(document.activeElement).toBe(document.body)
    root = createRoot(host)
    act(() => {
      root?.render(<Tour tour={tour} here="tracks" opener={opener} onEnd={vi.fn()} />)
    })
    await expect.element(balloon()).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    act(() => {
      root?.unmount()
    })
    root = undefined
    expect(document.activeElement).toBe(opener)
  })

  it('ends with Pular and with Esc', async () => {
    const onEnd = vi.fn()
    mount(onEnd)
    await expect.element(balloon()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    expect(onEnd).toHaveBeenCalledWith('skipped')
    act(() => {
      root?.unmount()
    })
    const skipped = vi.fn()
    mount(skipped)
    await page.getByRole('button', { name: 'Pular o guia' }).click()
    expect(skipped).toHaveBeenCalledWith('skipped')
  })

  it('ends when its area is left', () => {
    const onEnd = vi.fn()
    mount(onEnd)
    act(() => {
      root?.render(<Tour tour={tour} here="home" onEnd={onEnd} />)
    })
    expect(onEnd).toHaveBeenCalledWith('skipped')
  })

  it('started by itself, steps back rather than come over a menu that opened while it loaded', () => {
    // The guide chose a free screen, then a menu opened under the pointer before the guide's code
    // arrived: taking the focus now would close that menu under the person's hand.
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    const item = document.createElement('button')
    item.setAttribute('role', 'menuitem')
    item.textContent = 'Área 0'
    menu.append(item)
    document.body.append(menu)
    item.focus()
    const host = document.createElement('div')
    document.body.append(host)
    const onBusyScreen = vi.fn()
    const onEnd = vi.fn()
    root = createRoot(host)
    act(() => {
      root?.render(<Tour tour={tour} here="tracks" onEnd={onEnd} onBusyScreen={onBusyScreen} />)
    })
    expect(onBusyScreen).toHaveBeenCalledTimes(1)
    expect(onEnd).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(item)
  })

  it('started by itself on a free screen, comes on screen as usual', async () => {
    const onBusyScreen = vi.fn()
    const target = document.createElement('button')
    target.dataset['tour'] = 'first'
    document.body.append(target)
    const host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => {
      root?.render(<Tour tour={tour} here="tracks" onEnd={vi.fn()} onBusyScreen={onBusyScreen} />)
    })
    await expect.element(balloon()).toHaveFocus()
    expect(onBusyScreen).not.toHaveBeenCalled()
  })

  it('jumps between steps under reduced motion', async () => {
    document.documentElement.dataset['motion'] = 'reduce'
    mount(vi.fn())
    await expect.element(balloon()).toBeVisible()
    const animate = vi.spyOn(Element.prototype, 'animate')
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(page.getByRole('heading', { name: 'Sem alvo' })).toBeVisible()
    await expect.poll(() => animate.mock.calls.length).toBeGreaterThan(0)
    // Only the words fade in; nothing travels.
    for (const [frames] of animate.mock.calls) {
      for (const frame of frames as Keyframe[]) expect(frame['transform']).toBeUndefined()
    }
  })
})
