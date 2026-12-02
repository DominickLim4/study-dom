import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { InlineMarkdown } from './InlineMarkdown'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

function mount(text: string, onOpenLink?: (target: string, beside: boolean) => void): HTMLElement {
  const container = document.createElement('p')
  document.body.append(container)
  root = createRoot(container)
  root.render(<InlineMarkdown text={text} {...(onOpenLink === undefined ? {} : { onOpenLink })} />)
  return container
}

describe('formatted activity text', () => {
  it('draws emphasis, code and plain links, and opens a link between notes', async () => {
    const open = vi.fn()
    const container = mount(
      'Um *heap* **mínimo** usa `heapq`; veja [[Heaps|a nota]] e [a doc](https://exemplo.invalid).',
      open,
    )
    const link = page.getByRole('button', { name: 'a nota' })
    await expect.element(link).toBeVisible()

    expect(container.querySelector('em')?.textContent).toBe('heap')
    expect(container.querySelector('strong')?.textContent).toBe('mínimo')
    expect(container.querySelector('code')?.textContent).toBe('heapq')
    expect(container.textContent).toContain('a doc (https://exemplo.invalid)')
    expect(container.querySelector('a')).toBeNull()

    await userEvent.click(link)
    expect(open).toHaveBeenCalledWith('Heaps', false)
  })

  it('keeps raw HTML as text', async () => {
    const container = mount('<img src=x onerror="alert(1)"> <b>não</b>')
    await expect.element(page.getByText('<b>não</b>', { exact: false })).toBeVisible()
    expect(container.querySelector('img, b')).toBeNull()
  })
})
