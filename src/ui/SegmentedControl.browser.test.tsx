import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { SegmentedControl } from './SegmentedControl'

// A segmented control is a radio group: one tab stop (the option chosen), arrows move between
// options. Shift+Tab leaves it at once, also when another group comes just before it (the course
// screen's "Ler / Escrever" and "Confortável / Ampla"): it never sends the keyboard back in.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

function mount(onWidth: (value: string) => void = () => undefined): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  flushSync(() => {
    root?.render(
      <>
        <button type="button">Antes</button>
        <SegmentedControl
          label="Modo"
          value="read"
          options={[
            { value: 'read', label: 'Ler' },
            { value: 'write', label: 'Escrever' },
          ]}
          onValueChange={() => undefined}
        />
        <SegmentedControl
          label="Largura"
          value="comfortable"
          options={[
            { value: 'comfortable', label: 'Confortável' },
            { value: 'wide', label: 'Ampla' },
          ]}
          onValueChange={onWidth}
        />
        <button type="button">Depois</button>
      </>,
    )
  })
  return host
}

const focusedText = () => document.activeElement?.textContent

describe('SegmentedControl', () => {
  it('is left with Shift+Tab and Tab, one stop per group: the option chosen', async () => {
    const host = mount()
    host.querySelectorAll('button')[host.querySelectorAll('button').length - 1]?.focus()
    expect(focusedText()).toBe('Depois')

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    expect(focusedText()).toBe('Confortável')
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    expect(focusedText()).toBe('Ler')
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    expect(focusedText()).toBe('Antes')

    await userEvent.keyboard('{Tab}')
    expect(focusedText()).toBe('Ler')
    await userEvent.keyboard('{Tab}')
    expect(focusedText()).toBe('Confortável')
    await userEvent.keyboard('{Tab}')
    expect(focusedText()).toBe('Depois')
  })

  it('moves to the next option with an arrow key, and chooses it', async () => {
    const onWidth = vi.fn()
    const host = mount(onWidth)
    const comfortable = Array.from(host.querySelectorAll<HTMLElement>('[role="radio"]')).find(
      (radio) => radio.textContent === 'Confortável',
    )
    comfortable?.focus()
    // Held down as a person presses it: Radix chooses the option focused while an arrow is down.
    await userEvent.keyboard('{ArrowRight>}')
    await vi.waitFor(() => {
      expect(focusedText()).toBe('Ampla')
    })
    await userEvent.keyboard('{/ArrowRight}')
    expect(onWidth).toHaveBeenCalledWith('wide')
  })
})
